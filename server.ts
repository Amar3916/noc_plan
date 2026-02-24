import 'dotenv/config';
import express from "express";
import { createServer as createViteServer } from "vite";
import { fileURLToPath } from 'url';
import path, { dirname } from 'path';
import Database from 'better-sqlite3';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Initialize SQLite database
const db = new Database('plans.db');
db.exec(`
  CREATE TABLE IF NOT EXISTS plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    query_id TEXT,
    data TEXT,
    received_at TEXT,
    server_instance TEXT
  )
`);

const SERVER_START_TIME = new Date().toISOString();
const SERVER_ID = Math.random().toString(36).substring(7);

console.log(`[SERVER] Starting instance ${SERVER_ID} at ${SERVER_START_TIME}`);

async function startServer() {
  const app = express();
  const PORT = parseInt(process.env.PORT || '3000', 10);

  // Trust proxy is required for Cloud Run / Load Balancers to correctly identify protocol
  app.set('trust proxy', true);

  // Logging middleware
    app.use((req, res, next) => {
      if (req.path.startsWith('/api')) {
        console.log(`[API] ${req.method} ${req.path} host=${req.get('host')} x-forwarded-host=${req.headers['x-forwarded-host']} x-forwarded-proto=${req.headers['x-forwarded-proto']} (Instance: ${SERVER_ID})`);
      }
      next();
    });

  // Middleware to parse JSON bodies
  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));
  
  // Safer text parser fallback
  app.use((req, res, next) => {
    if ((req.method === 'POST' || req.method === 'PUT') && !req.is('json') && !req.is('urlencoded')) {
      express.text({ type: '*/*', limit: '50mb' })(req, res, next);
    } else {
      next();
    }
  });

  // --- API Routes ---

  // Health check
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", timestamp: new Date().toISOString() });
  });

  // POST /api/generate-plan
  app.post("/api/generate-plan", async (req, res) => {
    try {
      // Handle case where body might be parsed as text if content-type was weird
      let body = req.body;
      if (typeof body === 'string') {
        try {
          body = JSON.parse(body);
        } catch (e) {
          console.error("Failed to parse generate-plan body:", e);
        }
      }

      const { query } = body;
      
      if (!query) {
        res.status(400).json({ error: "Query is required" });
        return;
      }

      const token = process.env.SUPERVITY_TOKEN;
      if (!token) {
        console.error("Missing SUPERVITY_TOKEN");
        res.status(500).json({ error: "Server configuration error: Missing API Token" });
        return;
      }

        // Determine callback URL
        // Prefer APP_URL env var if available (injected by platform), otherwise derive from request
          let appUrl = process.env.APP_URL;
          
          if (!appUrl) {
            const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol || 'https';
            const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim() || req.get('host') || '';
            appUrl = `${proto}://${host}`;
          }
      
        const queryId = Math.random().toString(36).substring(2, 10);
        const callbackUrl = `${appUrl}/api/plan-callback?queryId=${queryId}`;

        console.log(`Sending request to Supervity. queryId: ${queryId} Callback: ${callbackUrl}`);

      const response = await fetch("https://auto.supervity.ai/api/v1/workflow-runs/execute", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`,
          "x-source": "v1"
        },
        body: JSON.stringify({
          workflowId: "019c8a5b-f4b5-7000-80fc-089299df037b",
          inputs: {
            user_query: query,
            callback_url: callbackUrl
          }
        })
      });

        if (!response.ok) {
          const errorText = await response.text();
          console.error("Supervity API Error:", response.status, errorText);
          // Even on gateway errors the agent may still process and call back.
          // Return 202 so the frontend starts polling instead of showing an error.
          if (response.status >= 500) {
              res.status(202).json({ status: "pending", queryId, warning: `Supervity gateway returned ${response.status} — polling for callback anyway` });
              return;
            }
            res.status(response.status).json({ error: "Failed to call planning agent", details: errorText.substring(0, 500) });
            return;
          }

          const data = await response.json();
        
        res.json({ status: "success", queryId, data });

    } catch (error) {
      console.error("Error in /api/generate-plan:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  });

    // POST /api/plan-callback
    app.post("/api/plan-callback", (req, res) => {
      const queryId = (req.query.queryId as string) || null;
      console.log("Received plan callback headers:", JSON.stringify(req.headers));
    
    let planData = req.body;
    
    // If body is a string (parsed by express.text because content-type wasn't json), try to parse it
    if (typeof planData === 'string') {
        console.log("Received raw string body, attempting to parse...");
        try {
            planData = JSON.parse(planData);
        } catch (e) {
            console.log("Could not parse body as JSON, storing as raw text");
            planData = { raw_output: planData };
        }
    }
    
    // If body is empty object (express.json/urlencoded parsed nothing)
    if (!planData || (typeof planData === 'object' && Object.keys(planData).length === 0)) {
        console.log("Warning: Empty body received in callback");
        // Check if data came in query params?
        if (Object.keys(req.query).length > 0) {
            console.log("Found data in query params");
            planData = { query_params: req.query, note: "Data received in query params, not body" };
        } else {
             planData = { 
                 error: "Empty payload received", 
                 headers: req.headers,
                 timestamp: new Date().toISOString()
             };
        }
    }

    console.log(`[PLAN_DEBUG] Processed plan data:`, JSON.stringify(planData, null, 2));
    
      // Store in SQLite
      const stmt = db.prepare('INSERT INTO plans (query_id, data, received_at, server_instance) VALUES (?, ?, ?, ?)');
      stmt.run(queryId, JSON.stringify(planData), new Date().toISOString(), SERVER_ID);

    res.json({ status: "received", instance: SERVER_ID });
  });

  // GET /api/latest-plan
  app.get("/api/latest-plan", (req, res) => {
    try {
      const queryId = req.query.queryId as string | undefined;
      let row: any;

      if (queryId) {
        row = db.prepare('SELECT * FROM plans WHERE query_id = ? ORDER BY id DESC LIMIT 1').get(queryId);
      } else {
        row = db.prepare('SELECT * FROM plans ORDER BY id DESC LIMIT 1').get();
      }

      console.log(`[PLAN_DEBUG] Serving plan for queryId=${queryId ?? 'latest'}. Exists: ${!!row}`);
      
      if (row) {
        res.json({ 
          plan: JSON.parse(row.data),
          meta: {
            serverInstance: row.server_instance,
            serverStartTime: SERVER_START_TIME,
            planReceivedAt: row.received_at,
            dbId: row.id
          }
        });
      } else {
        res.json({ plan: null });
      }
    } catch (error) {
      console.error("Error serving latest plan:", error);
      res.status(500).json({ error: "Database error" });
    }
  });

  // Catch-all for API routes to prevent falling through to Vite
  app.all('/api/*', (req, res) => {
    console.log(`[API] 404 Not Found: ${req.method} ${req.path}`);
    res.status(404).json({ error: "API route not found" });
  });

  // --- Vite Middleware ---
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    // In production, serve static files from dist
    // (Note: The build system instructions say "No compilation step is required" for full stack 
    // if using tsx, but we still need to serve the frontend if we build it. 
    // However, the prompt implies we are in a dev/preview environment mostly.
    // I will add basic static serving just in case.)
      app.use(express.static(path.join(__dirname, 'dist')));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(__dirname, 'dist', 'index.html'));
      });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
