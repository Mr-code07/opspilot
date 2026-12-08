
import { useState, useEffect } from "react";
import "./App.css";

const API_BASE_URL = "http://localhost:5000";

function App() {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [selectedFile, setSelectedFile] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [uploadStatus, setUploadStatus] = useState("");
  const [isUploading, setIsUploading] = useState(false);


useEffect(() => {
  async function loadDocuments() {
    try {
      const response = await fetch(`${API_BASE_URL}/api/documents`);
      const data = await response.json();

      if (response.ok && data.success) {
        setDocuments(data.documents);
      }
    } catch (error) {
      console.error("Could not load documents:", error.message);
    }
  }

  loadDocuments();
}, []);

async function handleUpload(event) {
  event.preventDefault();

  if (!selectedFile || isUploading) return;

  setIsUploading(true);
  setUploadStatus("");

  try {
    const formData = new FormData();

    formData.append("document", selectedFile);

    const response = await fetch(
      `${API_BASE_URL}/api/documents`,
      {
        method: "POST",
        body: formData,
      }
    );

    const data = await response.json();

    if (!response.ok || !data.success) {
      throw new Error(data.error || "Document upload failed.");
    }

    setDocuments((previousDocuments) => [
      data.document,
      ...previousDocuments,
    ]);

    setSelectedFile(null);
    setUploadStatus("Document processed successfully!");
  } catch (error) {
    setUploadStatus(error.message);
  } finally {
    setIsUploading(false);
  }
}


  
async function handleSubmit(event) {
  event.preventDefault();

  const question = input.trim();

  if (!question || isLoading) return;

  // Capture the existing conversation before adding the new question.
  const history = messages.slice(-12).map((message) => ({
    role: message.role,
    content: message.content,
  }));

  const userMessage = {
    id: Date.now(),
    role: "user",
    content: question,
  };

  setMessages((previousMessages) => [
    ...previousMessages,
    userMessage,
  ]);

  setInput("");
  setError("");
  setIsLoading(true);

  try {
    const response = await fetch(`${API_BASE_URL}/api/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: question,
        history,
      }),
    });

    const data = await response.json();

    if (!response.ok || !data.success) {
      throw new Error(data.error || "Something went wrong.");
    }

    const assistantMessage = {
      id: Date.now() + 1,
      role: "assistant",
      content: data.reply,
    };

    setMessages((prev) => [
  ...prev,
  {
    role: "assistant",
    content: data.reply,
    sources: data.sources || [],
  },
]);
  } catch (err) {
    setError(
      err.message || "Unable to connect to the OpsPilot server."
    );
  } finally {
    setIsLoading(false);
  }
}


  function handleNewChat() {
    setMessages([]);
    setInput("");
    setError("");
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">O</div>
          <span>OpsPilot</span>
        </div>

        <button className="new-chat" onClick={handleNewChat}>
          + New conversation
        </button>

        <div className="sidebar-label">WORKSPACE</div>
        <div className="workspace-item">◈ Business assistant</div>


<div className="document-section">
  <div className="sidebar-label">KNOWLEDGE BASE</div>

  <form onSubmit={handleUpload} className="upload-form">
    <label className="file-picker">
      + Choose PDF or TXT
      <input
        type="file"
        accept=".pdf,.txt"
        onChange={(event) =>
          setSelectedFile(event.target.files[0] || null)
        }
      />
    </label>

    {selectedFile && (
      <p className="selected-file">{selectedFile.name}</p>
    )}

    <button
      type="submit"
      className="upload-button"
      disabled={!selectedFile || isUploading}
    >
      {isUploading ? "Processing..." : "Upload document"}
    </button>
  </form>

  {uploadStatus && (
    <p className="upload-status">{uploadStatus}</p>
  )}

  <div className="document-list">
    {documents.map((document) => (
      <div className="document-item" key={document.id}>
        <span>▤</span>
        <div>
          <strong>{document.filename}</strong>
          <small>{document.characters} characters</small>
        </div>
      </div>
    ))}
  </div>
</div>


        <div className="sidebar-bottom">
          <div className="avatar">OP</div>
          <div>
            <strong>OpsPilot Workspace</strong>
            <span>Local development</span>
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <span>Business Assistant</span>
          <span className="status">
            <span className="status-dot"></span>
            Development mode
          </span>
        </header>

        <section className="chat-area">
          {messages.length === 0 ? (
            <div className="welcome">
              <div className="welcome-icon">✦</div>
              <p className="eyebrow">YOUR BUSINESS, CONNECTED</p>
              <h1>How can I help<br />your operations today?</h1>
              <p className="subtitle">
                Ask questions about business documents,
                inventory, and daily operations.
              </p>

              <div className="suggestions">
                <button onClick={() => setInput("What can OpsPilot help me with?")}>
                  <span>✦</span>
                  What can OpsPilot do?
                </button>

                <button onClick={() => setInput("How can I manage inventory?")}>
                  <span>▦</span>
                  Inventory management
                </button>

                <button onClick={() => setInput("How does document search work?")}>
                  <span>⌕</span>
                  Search business documents
                </button>
              </div>
            </div>
          ) : (
            <div className="messages">
              {messages.map((message) => (
                <div className={`message ${message.role}`} key={message.id}>
                  <div className="message-avatar">
                    {message.role === "user" ? "You" : "AI"}
                  </div>

                  <div className="message-content">
                    <strong>
                      {message.role === "user" ? "You" : "OpsPilot"}
                    </strong>
                    <p>{message.content}</p>
                    {message.role === "assistant" &&
                    message.sources?.length > 0 && (
                      <div className="message-sources">
                        <div className="sources-heading">
                          <span>Sources</span>
                        </div>

                        {message.sources.map((source, sourceIndex) => (
                          <div className="source-item" key={sourceIndex}>
                            <span className="source-icon">📄</span>

                            <div className="source-details">
                              <strong>{source.filename}</strong>
                              <small>
                                Relevance score: {(source.score * 100).toFixed(1)}%
                              </small>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {isLoading && (
                <div className="loading-message">
                  OpsPilot is thinking...
                </div>
              )}

              {error && (
                <div className="error-message">
                  {error}
                </div>
              )}
            </div>
          )}
        </section>

        <div className="composer-wrapper">
          <form className="composer" onSubmit={handleSubmit}>
            <input
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Ask OpsPilot about your business..."
            />

            <button type="submit" disabled={!input.trim() || isLoading}>
              {isLoading ? "..." : "↑"}
            </button>
          </form>

          <p className="disclaimer">
            OpsPilot is under development. Responses are currently from a test backend.
          </p>
        </div>
      </main>
    </div>
  );
}

export default App;
