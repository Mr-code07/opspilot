
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";
import multer from "multer";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import path from "path";
import { randomUUID } from "crypto";
import { mkdir, writeFile, readdir, readFile } from "fs/promises";
import { fileURLToPath } from "url";
import { parse } from "csv-parse/sync";

dotenv.config();

const app = express();

// Middleware.
app.use(cors());
app.use(express.json({ limit: "1mb" }));

const PORT = process.env.PORT || 5000;

// Resolve the server directory.
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Local storage for extracted document text.
const PROCESSED_DIR = path.join(__dirname, "data", "processed");

await mkdir(PROCESSED_DIR, { recursive: true });

// Initialize Gemini.
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
});

const MODEL_NAME = "gemini-3.1-flash-lite";

async function generateWithRetry(request, maxRetries = 3) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await ai.models.generateContent(request);
    } catch (error) {
      const status = error.status || error.code;

      const isTemporaryError =
        status === 503 ||
        status === 429 ||
        status >= 500;

      if (!isTemporaryError || attempt === maxRetries) {
        throw error;
      }

      const delay = 1000 * Math.pow(2, attempt);

      console.log(
        `Gemini temporarily unavailable. Retrying in ${delay / 1000}s...`
      );

      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

const EMBEDDING_MODEL = "gemini-embedding-001";

const VECTOR_STORE_PATH = path.join(
  __dirname,
  "data",
  "vector-store.json"
);

function splitIntoChunks(text, chunkSize = 1200, overlap = 200) {
  const chunks = [];

  let start = 0;

  while (start < text.length) {
    const end = Math.min(start + chunkSize, text.length);

    const chunk = text.slice(start, end).trim();

    if (chunk) {
      chunks.push(chunk);
    }

    if (end === text.length) {
      break;
    }

    start += chunkSize - overlap;
  }

  return chunks;
}

async function generateEmbeddings(texts, taskType) {
  const allEmbeddings = [];

  // Process in batches to avoid sending too much at once.
  for (let i = 0; i < texts.length; i += 20) {
    const batch = texts.slice(i, i + 20);

    const response = await ai.models.embedContent({
      model: EMBEDDING_MODEL,
      contents: batch,
      config: {
        taskType,
      },
    });

    const embeddings = response.embeddings || [];

    if (embeddings.length !== batch.length) {
      throw new Error("Embedding response count did not match input.");
    }

    for (const embedding of embeddings) {
      if (!embedding.values) {
        throw new Error("An embedding vector was missing.");
      }

      allEmbeddings.push(embedding.values);
    }
  }

  return allEmbeddings;
}

async function loadVectorStore() {
  try {
    const file = await readFile(VECTOR_STORE_PATH, "utf-8");
    return JSON.parse(file);
  } catch (error) {
    if (error.code === "ENOENT") {
      return [];
    }

    throw error;
  }
}

async function saveVectorStore(vectors) {
  await writeFile(
    VECTOR_STORE_PATH,
    JSON.stringify(vectors),
    "utf-8"
  );
}

async function readInventory() {
  const inventoryPath = path.join(
    __dirname,
    "data",
    "inventory.csv"
  );

  const csvContent = await readFile(inventoryPath, "utf-8");

  const records = parse(csvContent, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  });

  return records.map((item) => ({
    sku: item.sku,
    product: item.product,
    category: item.category,
    quantity: Number(item.quantity),
    unit: item.unit,
    expiryDate: item.expiryDate,
    batch: item.batch,
  }));
}

async function getInventory(product = "") {
  const inventory = await readInventory();

  if (!product.trim()) {
    return inventory;
  }

  const searchTerm = product.trim().toLowerCase();

  return inventory.filter((item) =>
    item.product.toLowerCase().includes(searchTerm)
  );
}

async function getExpiringInventory(days = 7) {
  const inventory = await readInventory();

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  const cutoff = new Date(today);
  cutoff.setUTCDate(cutoff.getUTCDate() + days);

  return inventory
    .filter((item) => {
      const expiry = new Date(`${item.expiryDate}T00:00:00Z`);

      return (
        !Number.isNaN(expiry.getTime()) &&
        expiry >= today &&
        expiry <= cutoff
      );
    })
    .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
}

const inventoryTools = [
  {
    functionDeclarations: [
      {
        name: "get_inventory",
        description:
          "Retrieve current inventory records. Use this when the user asks about available stock, product quantities, batches, or product details.",
        parameters: {
          type: "OBJECT",
          properties: {
            product: {
              type: "STRING",
              description:
                "Optional product name to filter inventory, such as Chicken Momo or Paneer Momo.",
            },
          },
          required: [],
        },
      },
      {
        name: "get_expiring_inventory",
        description:
          "Find inventory batches expiring within a specified number of days. Use this when the user asks about expiry, soon-to-expire products, or expiry risk.",
        parameters: {
          type: "OBJECT",
          properties: {
            days: {
              type: "INTEGER",
              description:
                "Number of days from today to check for expiry. Defaults to 7.",
            },
          },
          required: [],
        },
      },
    ],
  },
];

async function executeInventoryTool(name, args = {}) {
  switch (name) {
    case "get_inventory": {
      const product =
        typeof args.product === "string" ? args.product : "";

      return await getInventory(product);
    }

    case "get_expiring_inventory": {
      const days =
        args.days === undefined ? 7 : Number(args.days);

      if (!Number.isInteger(days) || days < 0 || days > 365) {
        throw new Error("Expiry days must be between 0 and 365.");
      }

      return await getExpiringInventory(days);
    }

    default:
      throw new Error(`Unknown inventory tool: ${name}`);
  }
}

function cosineSimilarity(vectorA, vectorB) {
  if (vectorA.length !== vectorB.length) {
    throw new Error("Embedding dimensions do not match.");
  }

  let dotProduct = 0;
  let magnitudeA = 0;
  let magnitudeB = 0;

  for (let i = 0; i < vectorA.length; i++) {
    dotProduct += vectorA[i] * vectorB[i];
    magnitudeA += vectorA[i] ** 2;
    magnitudeB += vectorB[i] ** 2;
  }

  if (magnitudeA === 0 || magnitudeB === 0) {
    return 0;
  }

  return (
    dotProduct /
    (Math.sqrt(magnitudeA) * Math.sqrt(magnitudeB))
  );
}

// Multer configuration.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB maximum
  },
  fileFilter: (req, file, callback) => {
    const allowedExtensions = [".pdf", ".txt"];
    const extension = path.extname(file.originalname).toLowerCase();

    if (allowedExtensions.includes(extension)) {
      callback(null, true);
    } else {
      callback(new Error("Only PDF and TXT files are allowed."));
    }
  },
});

app.post("/api/search", async (req, res) => {
  try {
    const { query } = req.body;

    if (!query || typeof query !== "string" || !query.trim()) {
      return res.status(400).json({
        success: false,
        error: "A valid search query is required.",
      });
    }

    // Generate an embedding for the user's question.
    const [queryEmbedding] = await generateEmbeddings(
      [query.trim()],
      "RETRIEVAL_QUERY"
    );

    // Load stored document vectors.
    const vectorStore = await loadVectorStore();

    if (vectorStore.length === 0) {
      return res.status(200).json({
        success: true,
        results: [],
        message: "No documents have been indexed yet.",
      });
    }

    // Calculate similarity against every stored chunk.
    const results = vectorStore
      .map((item) => ({
        id: item.id,
        documentId: item.documentId,
        filename: item.filename,
        text: item.chunk,
        score: cosineSimilarity(
          queryEmbedding,
          item.embedding
        ),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);

    res.status(200).json({
      success: true,
      results,
    });
  } catch (error) {
    console.error("Semantic search error:", error);

    res.status(500).json({
      success: false,
      error: error.message || "Unable to search documents.",
    });
  }
});

// Get all inventory records.
app.get("/api/inventory", async (req, res) => {
  try {
    const inventory = await readInventory();

    res.json({
      success: true,
      count: inventory.length,
      inventory,
    });
  } catch (error) {
    console.error("Inventory error:", error);

    res.status(500).json({
      success: false,
      error: "Unable to read inventory.",
    });
  }
});

// Get products expiring within a given number of days.
app.get("/api/inventory/expiring", async (req, res) => {
  try {
    const days = Number(req.query.days ?? 7);

    if (!Number.isInteger(days) || days < 0 || days > 365) {
      return res.status(400).json({
        success: false,
        error: "Days must be a whole number between 0 and 365.",
      });
    }

    const inventory = await readInventory();

    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);

    const cutoff = new Date(today);
    cutoff.setUTCDate(cutoff.getUTCDate() + days);

    const expiring = inventory
      .filter((item) => {
        const expiry = new Date(`${item.expiryDate}T00:00:00Z`);

        return (
          !Number.isNaN(expiry.getTime()) &&
          expiry >= today &&
          expiry <= cutoff
        );
      })
      .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));

    res.json({
      success: true,
      days,
      count: expiring.length,
      inventory: expiring,
    });
  } catch (error) {
    console.error("Expiry lookup error:", error);

    res.status(500).json({
      success: false,
      error: "Unable to check expiring inventory.",
    });
  }
});

// Health check.
app.get("/api/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "OpsPilot backend is running!",
  });
});

// Gemini chat endpoint with conversation history.

app.post("/api/chat", async (req, res) => {
  try {
    const { message, history = [] } = req.body || {};

    if (!message || typeof message !== "string" || !message.trim()) {
      return res.status(400).json({
        success: false,
        error: "A valid message is required.",
      });
    }

    if (message.length > 4000) {
  return res.status(400).json({
    success: false,
    error: "Message is too long. Please keep it under 4000 characters.",
  });
}

    // 1. Load documents. Inventory tools can work even without documents.
    const vectorStore = await loadVectorStore();

    let relevantChunks = [];

    // 2. Search documents only if documents have been indexed.
    if (vectorStore.length > 0) {
      const [queryEmbedding] = await generateEmbeddings(
        [message.trim()],
        "RETRIEVAL_QUERY"
      );

      relevantChunks = vectorStore
        .map((item) => ({
          ...item,
          score: cosineSimilarity(queryEmbedding, item.embedding),
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 3);
    }

    // 3. Prepare document context.
    const context = relevantChunks.length > 0
      ? relevantChunks
          .map(
            (item, index) =>
              `Document ${index + 1}: ${item.filename}\n` +
              `Content: ${item.chunk}`
          )
          .join("\n\n")
      : "No business documents have been uploaded or indexed.";

    // 4. Prepare recent conversation history.
    const safeHistory = Array.isArray(history)
      ? history
          .filter(
            (item) =>
              item &&
              ["user", "assistant"].includes(item.role) &&
              typeof (item.content || item.text) === "string"
          )
          .slice(-10)
          .map((item) => ({
            role: item.role === "assistant" ? "model" : "user",
            parts: [{ text: item.content || item.text }],
          }))
      : [];

    const systemInstruction = `
You are OpsPilot, an AI-powered business operations assistant.

You can answer questions using the business document context below.
You can also call inventory tools to retrieve live inventory data.

BUSINESS DOCUMENT CONTEXT:
${context}

RULES:
1. Use document context for company policies and procedures.
2. Use inventory tools for stock quantities, batches, and expiry information.
3. Never invent inventory numbers or business policies.
4. If the documents do not contain the answer, say so.
5. If live inventory data is unavailable, say so.
6. Clearly distinguish document information from live inventory information.
7. Do not claim a tool was executed unless it actually was.
    `;

    // 5. First Gemini request: decide whether an inventory tool is needed.
    const initialResponse = await generateWithRetry({
      model: MODEL_NAME,
      contents: [
        ...safeHistory,
        {
          role: "user",
          parts: [{ text: message.trim() }],
        },
      ],
      config: {
        systemInstruction,
        tools: inventoryTools,
      },
    });

    const functionCalls = initialResponse.functionCalls || [];
    let finalResponse = initialResponse;

    // 6. Execute requested inventory tools.
    if (functionCalls.length > 0) {
      const functionResults = [];

      for (const call of functionCalls) {
        try {
          const result = await executeInventoryTool(
            call.name,
            call.args || {}
          );

          functionResults.push({
            functionResponse: {
              name: call.name,
              response: { result },
            },
          });
        } catch (toolError) {
          console.error("Inventory tool error:", toolError);

          functionResults.push({
            functionResponse: {
              name: call.name,
              response: { error: toolError.message },
            },
          });
        }
      }

      // Preserve Gemini's original function-call content.
      // This also preserves the thought signature.
      const modelToolCallContent =
        initialResponse.candidates?.[0]?.content;

      if (!modelToolCallContent) {
        throw new Error(
          "Gemini did not return its original tool-call content."
        );
      }

      // 7. Send the original tool-call content and actual results to Gemini.
      finalResponse = await generateWithRetry({
        model: MODEL_NAME,
        contents: [
          ...safeHistory,
          {
            role: "user",
            parts: [{ text: message.trim() }],
          },
          modelToolCallContent,
          {
            role: "user",
            parts: functionResults,
          },
        ],
        config: {
          systemInstruction: `
You are OpsPilot.

Answer using the retrieved business document context and the actual tool results in this conversation.

Do not invent quantities, batches, expiry dates, or policies.
If a tool returns an error, explain that the inventory lookup failed.
If a tool returns an empty list, say no matching inventory records were found.
Mention that inventory figures come from the inventory CSV.

Business document context:
${context}
          `,
        },
      });
    }

    // 8. Return the answer, document sources, and executed tools.
    const sources = relevantChunks.map((item) => ({
      filename: item.filename,
      score: Number(item.score.toFixed(4)),
      excerpt: item.chunk.slice(0, 250),
    }));

    return res.status(200).json({
      success: true,
      reply: finalResponse.text,
      sources,
      toolsUsed: functionCalls.map((call) => call.name),
    });
  } catch (error) {
    console.error("RAG chat error:", error);

    return res.status(500).json({
      success: false,
      error: error.message || "Unable to generate an answer.",
    });
  }
});


// Upload and process a PDF or TXT document.
app.post("/api/documents", upload.single("document"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        error: "Please select a PDF or TXT document.",
      });
    }

    const extension = path.extname(req.file.originalname).toLowerCase();

    let extractedText = "";

    if (extension === ".pdf") {
      const pdfData = await pdf(req.file.buffer);
      extractedText = pdfData.text;
    } else {
      extractedText = req.file.buffer.toString("utf-8");
    }

    extractedText = extractedText.trim();

    if (!extractedText) {
      return res.status(400).json({
        success: false,
        error: "No readable text was found in this document.",
      });
    }

    // Create a unique ID so files never overwrite each other.
    const documentId = randomUUID();
    const outputPath = path.join(
      PROCESSED_DIR,
      `${documentId}.txt`
    );

    // Save the original extracted text.
await writeFile(outputPath, extractedText, "utf-8");

// 1. Split the document into chunks.
const chunks = splitIntoChunks(extractedText);

// 2. Generate embeddings for every chunk.
const embeddings = await generateEmbeddings(
  chunks,
  "RETRIEVAL_DOCUMENT"
);

// 3. Load the existing vector store.
const vectorStore = await loadVectorStore();

// 4. Store each chunk with its embedding and source.
const newVectors = chunks.map((chunk, index) => ({
  id: `${documentId}-${index}`,
  documentId,
  filename: path.basename(req.file.originalname),
  chunk,
  embedding: embeddings[index],
}));

// 5. Save the updated vector store.
await saveVectorStore([
  ...vectorStore,
  ...newVectors,
]);

    res.status(201).json({
      success: true,
      message: "Document uploaded and indexed successfully.",
      document: {
        id: documentId,
        filename: path.basename(req.file.originalname),
        characters: extractedText.length,
        chunks: chunks.length,
      },
    });
  } catch (error) {
    console.error("Document processing error:", error.message);

    res.status(500).json({
      success: false,
      error: "Unable to process this document.",
    });
  }
});

// List documents already processed.
app.get("/api/documents", async (req, res) => {
  try {
    const files = await readdir(PROCESSED_DIR);

    const documents = await Promise.all(
      files
        .filter((file) => file.endsWith(".txt"))
        .map(async (file) => {
          const text = await readFile(
            path.join(PROCESSED_DIR, file),
            "utf-8"
          );

          return {
            id: path.basename(file, ".txt"),
            filename: file,
            characters: text.length,
          };
        })
    );

    res.status(200).json({
      success: true,
      documents,
    });
  } catch (error) {
    console.error("Document listing error:", error.message);

    res.status(500).json({
      success: false,
      error: "Unable to retrieve documents.",
    });
  }
});

// Handle upload errors, including file type and size errors.
app.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    return res.status(400).json({
      success: false,
      error:
        error.code === "LIMIT_FILE_SIZE"
          ? "File size must be 10 MB or less."
          : error.message,
    });
  }

  if (error) {
    return res.status(400).json({
      success: false,
      error: error.message,
    });
  }

  next();
});

// Start server.
app.listen(PORT, () => {
  console.log(`OpsPilot backend running on http://localhost:${PORT}`);
});
