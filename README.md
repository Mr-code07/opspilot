
# OpsPilot — AI Business Operations Copilot

OpsPilot is an AI-powered business operations assistant that helps employees retrieve business information, understand company policies, and access inventory data through natural-language conversations.

The application combines Retrieval-Augmented Generation (RAG), semantic search, and backend tool calling to provide answers grounded in business documents and live inventory records.

## Features

- **AI Chat Interface:** Ask business-related questions using a conversational interface.
- **Document Processing:** Upload PDF and TXT documents.
- **Semantic Search:** Convert document chunks and user questions into embeddings to find relevant information.
- **Retrieval-Augmented Generation:** Provide relevant document context to the LLM before generating answers.
- **Source References:** Display document filenames and relevant excerpts.
- **Inventory Lookup:** Retrieve product quantities, batches, and expiry dates from CSV data.
- **AI Function Calling:** Allow Gemini to request backend inventory operations.
- **Conversation History:** Maintain recent conversation context during a chat.
- **Automated Tests:** Validate important backend API endpoints.

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React, Vite |
| Backend | Node.js, Express |
| AI Model | Google Gemini API |
| Embedding Model | gemini-embedding-001 |
| RAG | Custom implementation |
| Vector Storage | JSON-based persistent vector store |
| Similarity Search | Cosine similarity |
| Document Processing | PDF.js |
| Inventory Data | CSV |
| Testing | Node.js built-in test runner |
| Version Control | Git, GitHub |

## Architecture

```mermaid
flowchart TD
    A[User] --> B[React Frontend]
    B --> C[Express Backend]

    C --> D[Chat API]
    C --> E[Document Upload API]
    C --> F[Inventory API]

    E --> G[PDF / TXT Extraction]
    G --> H[Text Chunking]
    H --> I[Gemini Embeddings]
    I --> J[JSON Vector Store]

    D --> K[Query Embedding]
    K --> L[Semantic Search]
    J --> L

    L --> M[Relevant Document Context]
    M --> N[Gemini LLM]

    N --> O{Inventory Tool Needed?}
    O -->|Yes| P[Backend Inventory Functions]
    P --> Q[Inventory CSV]
    Q --> N

    O -->|No| R[Final Answer]
    N --> R
    R --> B
```

## How RAG Works in OpsPilot

1. A user uploads a PDF or TXT business document.
2. The backend extracts its text.
3. The text is split into smaller overlapping chunks.
4. Gemini generates embeddings for each chunk.
5. The embeddings are stored in a local JSON-based vector store.
6. When a user asks a question, OpsPilot generates a query embedding.
7. Cosine similarity identifies the most relevant document chunks.
8. The retrieved context is passed to Gemini to generate a grounded answer.
9. Relevant document sources are returned to the frontend.

## Inventory Tool Calling

OpsPilot also supports backend functions that Gemini can request when a question requires live inventory information.

Available functions:

- `get_inventory` — retrieve stock information for a product.
- `get_expiring_inventory` — retrieve products approaching their expiry dates.

The backend executes the requested function and sends the actual result back to Gemini to generate the final response.

## Project Structure

```text
opspilot/
├── client/
│   └── React frontend
├── server/
│   ├── data/
│   │   ├── inventory.csv
│   │   ├── processed/
│   │   └── vector-store.json
│   ├── tests/
│   │   └── api.test.js
│   ├── index.js
│   └── package.json
├── .gitignore
└── README.md
```

## Getting Started

### Prerequisites

- Node.js
- npm
- Google Gemini API key

### 1. Clone the repository

```bash
git clone YOUR_GITHUB_REPOSITORY_URL
cd opspilot
```

### 2. Install frontend dependencies

```bash
cd client
npm install
```

### 3. Install backend dependencies

Open another terminal:

```bash
cd server
npm install
```

### 4. Configure environment variables

Inside the `server` folder, copy `.env.example` to `.env`.

Add your Gemini API key:

```env
PORT=5000
GEMINI_API_KEY=your_actual_api_key
```

### 5. Start the backend

From the `server` folder:

```bash
npm run dev
```

Backend runs at:

`http://localhost:5000`

### 6. Start the frontend

From the `client` folder:

```bash
npm run dev
```

Open the Vite URL shown in your terminal, usually:

`http://localhost:5173`

### 7. Run backend tests

From the `server` folder:

```bash
npm test
```

## API Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/health` | Backend health check |
| POST | `/api/chat` | AI chat with RAG and tool calling |
| POST | `/api/documents` | Upload and index documents |
| GET | `/api/documents` | List indexed documents |
| POST | `/api/search` | Semantic document search |
| GET | `/api/inventory` | Retrieve inventory |
| GET | `/api/inventory/expiring` | Retrieve expiry information |

## Engineering Concepts Demonstrated

- REST API development
- React frontend and Express backend integration
- LLM API integration
- Embeddings and semantic search
- Retrieval-Augmented Generation (RAG)
- AI function calling
- PDF text extraction
- Vector similarity calculations
- CSV data processing
- API validation and error handling
- Automated integration testing
- Environment variable and API key management

## Current Limitations

- The vector store is a custom JSON-based implementation, not a managed vector database.
- Uploaded documents and vector data are stored locally.
- Conversation history is maintained in frontend state and is not persisted across refreshes.
- Inventory information comes from the sample CSV file.
- Authentication and multi-user access control are not implemented.
- The application is an MVP and is not production-hardened.

## Future Improvements

- Persistent database integration.
- Dedicated vector database.
- User authentication and role-based access.
- Inventory database integration.
- Document deletion and re-indexing.
- Evaluation dataset for RAG answer quality.
- Deployment and monitoring.

---

**OpsPilot** — Turning business data into actionable answers.
