
import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";

const PORT = 5001;
const BASE_URL = `http://localhost:${PORT}`;

let serverProcess;

function findInventoryRecords(value) {
  if (Array.isArray(value)) {
    if (
      value.some(
        (item) =>
          item &&
          typeof item === "object" &&
          "product" in item &&
          "expiryDate" in item
      )
    ) {
      return value;
    }

    for (const item of value) {
      const result = findInventoryRecords(item);
      if (result) return result;
    }
  }

  if (value && typeof value === "object") {
    for (const item of Object.values(value)) {
      const result = findInventoryRecords(item);
      if (result) return result;
    }
  }

  return null;
}

async function waitForServer() {
  for (let attempt = 0; attempt < 30; attempt++) {
    try {
      const response = await fetch(`${BASE_URL}/api/health`);
      if (response.ok) return;
    } catch {
      // Server may still be starting.
    }

    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  throw new Error("Test server did not start within 15 seconds.");
}

before(async () => {
  serverProcess = spawn(process.execPath, ["index.js"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(PORT),
    },
    stdio: "inherit",
  });

  await waitForServer();
});

after(() => {
  if (serverProcess) {
    serverProcess.kill();
  }
});

test("GET /api/health should return a successful response", async () => {
  const response = await fetch(`${BASE_URL}/api/health`);
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.success, true);
});

test("GET /api/inventory should return inventory records", async () => {
  const response = await fetch(`${BASE_URL}/api/inventory`);
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.success, true);

  const records = findInventoryRecords(data);

  assert.ok(records, "Inventory records array was not found.");
  assert.ok(records.length > 0, "Inventory should not be empty.");

  assert.ok(
    records.some((item) => item.product === "Chicken Momo"),
    "Chicken Momo should exist in the sample inventory."
  );
});

test("GET /api/inventory/expiring should return valid expiry records", async () => {
  const days = 7;

  const response = await fetch(
    `${BASE_URL}/api/inventory/expiring?days=${days}`
  );

  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.success, true);

  const records = findInventoryRecords(data);

  assert.ok(records, "Expiry records array was not found.");

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  const cutoff = new Date(today);
  cutoff.setUTCDate(cutoff.getUTCDate() + days);

  for (const item of records) {
    const expiry = new Date(`${item.expiryDate}T00:00:00Z`);

    assert.ok(!Number.isNaN(expiry.getTime()), "Invalid expiry date.");
    assert.ok(expiry >= today, "An already-expired item was returned.");
    assert.ok(expiry <= cutoff, "An item outside the requested period was returned.");
  }
});
