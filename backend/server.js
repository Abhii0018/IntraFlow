const express = require("express");
const cors = require("cors");
const { execFile } = require("child_process");
const { promisify } = require("util");

const app = express();
const PORT = process.env.PORT || 3000;
const exec = promisify(execFile);

// Enable CORS for frontend clients (support localhost, 127.0.0.1 on 8080 or other dev ports)
app.use(cors({
    origin: true,
    credentials: true
}));

app.use(express.json());

// Validation helper for container identifier to prevent arbitrary parameter abuse
function isValidId(id) {
    return typeof id === "string" && /^[a-zA-Z0-9_.\-]+$/.test(id);
}

// Check backend health
app.get("/api/health", (req, res) => {
    res.json({
        status: "Online",
        message: "Infrastructure API is running",
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString()
    });
});

// Get Docker system information
app.get("/api/system/info", async (req, res) => {
    try {
        const [infoResult, versionResult] = await Promise.all([
            exec("docker", ["info", "--format", "{{json .}}"]),
            exec("docker", ["version", "--format", "{{json .}}"])
        ]);

        const info = JSON.parse(infoResult.stdout.trim() || "{}");
        const version = JSON.parse(versionResult.stdout.trim() || "{}");

        res.json({
            containersTotal: info.Containers ?? 0,
            containersRunning: info.ContainersRunning ?? 0,
            containersPaused: info.ContainersPaused ?? 0,
            containersStopped: info.ContainersStopped ?? 0,
            imagesCount: info.Images ?? 0,
            serverVersion: version.Server?.Version ?? info.ServerVersion ?? "Unknown",
            apiVersion: version.Server?.ApiVersion ?? "Unknown",
            os: info.OperatingSystem ?? version.Server?.Os ?? "Unknown",
            arch: info.Architecture ?? version.Server?.Arch ?? "Unknown",
            cpus: info.NCPU ?? 0,
            totalMemory: info.MemTotal ? (info.MemTotal / (1024 * 1024 * 1024)).toFixed(2) + " GiB" : "Unknown",
            dockerRootDir: info.DockerRootDir ?? "",
            serverTime: info.SystemTime ?? new Date().toISOString()
        });
    } catch (error) {
        res.status(500).json({
            error: "Unable to fetch system information",
            details: error.message
        });
    }
});

// Get Configuration Management status (Ansible & Puppet)
app.get("/api/system/config-management", (req, res) => {
    const fs = require("fs");
    const path = require("path");
    const ansiblePlaybook = path.join(__dirname, "../ansible/playbook.yml");
    const puppetManifest = path.join(__dirname, "../puppet/manifests/site.pp");

    res.json({
        ansible: {
            configured: fs.existsSync(ansiblePlaybook),
            playbookPath: "ansible/playbook.yml",
            inventory: "ansible/inventory.ini",
            roles: ["docker_setup", "intraflow_app"]
        },
        puppet: {
            configured: fs.existsSync(puppetManifest),
            manifestPath: "puppet/manifests/site.pp",
            modules: ["puppetlabs-docker", "puppetlabs-nodejs"]
        },
        status: "Active"
    });
});

// Get all Docker containers
app.get("/api/containers", async (req, res) => {
    try {
        const { stdout } = await exec("docker", [
            "ps", "-a", "--format", "{{json .}}"
        ]);

        const containers = stdout.trim()
            ? stdout.trim().split("\n").map(line => {
                try { return JSON.parse(line); } catch (e) { return null; }
            }).filter(Boolean)
            : [];

        res.json(containers);
    } catch (error) {
        res.status(500).json({
            error: "Unable to fetch containers",
            details: error.message
        });
    }
});

// Get actual Docker resource statistics
app.get("/api/stats", async (req, res) => {
    try {
        const { stdout } = await exec("docker", [
            "stats", "--no-stream", "--format", "{{json .}}"
        ]);

        const stats = stdout.trim()
            ? stdout.trim().split("\n").map(line => {
                try { return JSON.parse(line); } catch (e) { return null; }
            }).filter(Boolean)
            : [];

        res.json(stats);
    } catch (error) {
        res.status(500).json({
            error: "Unable to fetch Docker statistics",
            details: error.message
        });
    }
});

// Inspect a single container
app.get("/api/containers/:id/inspect", async (req, res) => {
    const { id } = req.params;
    if (!isValidId(id)) {
        return res.status(400).json({ error: "Invalid container ID format" });
    }

    try {
        const { stdout } = await exec("docker", ["inspect", id]);
        const data = JSON.parse(stdout.trim());
        res.json(Array.isArray(data) ? data[0] : data);
    } catch (error) {
        res.status(500).json({
            error: `Unable to inspect container ${id}`,
            details: error.message
        });
    }
});

// Get logs for a single container
app.get("/api/containers/:id/logs", async (req, res) => {
    const { id } = req.params;
    const lines = parseInt(req.query.lines, 10) || 100;
    if (!isValidId(id)) {
        return res.status(400).json({ error: "Invalid container ID format" });
    }

    try {
        const { stdout, stderr } = await exec("docker", [
            "logs",
            "--tail", String(Math.min(lines, 500)),
            "--timestamps",
            id
        ]);
        const output = (stdout || "") + (stderr ? "\n" + stderr : "");
        res.json({
            id,
            logs: output.trim() ? output.trim().split("\n") : ["(No logs recorded yet)"]
        });
    } catch (error) {
        res.status(500).json({
            error: `Unable to fetch logs for container ${id}`,
            details: error.message
        });
    }
});

// Helper to extract clean Docker daemon error messages
function extractDockerError(err) {
    const fullText = (err.stderr || err.message || "").trim();
    const daemonMatch = fullText.match(/Error response from daemon:\s*([^\n\r]+)/i);
    if (daemonMatch) return daemonMatch[1].trim();
    const lines = fullText.split("\n").map(l => l.trim()).filter(Boolean);
    const errLine = lines.find(l => l.startsWith("Error:") || l.startsWith("Error response"));
    if (errLine) return errLine;
    return fullText.replace(/^Command failed:.*?\n/s, "").trim() || "Docker daemon command failed";
}

// Execute docker action with auto-repair for broken networks
async function runDockerAction(action, id) {
    const actionPast = action === "stop" ? "stopped" : action + "ed";
    try {
        await exec("docker", [action, id]);
        return { success: true, message: `Container ${id} ${actionPast} successfully` };
    } catch (firstErr) {
        const errMsg = firstErr.stderr || firstErr.message || "";
        const netMatch = errMsg.match(/network ([a-zA-Z0-9_\-]+) not found/i);
        if (netMatch && (action === "start" || action === "restart")) {
            const missingNet = netMatch[1];
            try {
                // Auto-recover container from disconnected/deleted network
                await exec("docker", ["network", "disconnect", "-f", missingNet, id]).catch(() => {});
                await exec("docker", ["network", "connect", "bridge", id]).catch(() => {});
                await exec("docker", [action, id]);
                return {
                    success: true,
                    message: `Container ${id} ${actionPast} successfully (repaired missing network: ${missingNet})`
                };
            } catch (retryErr) {
                throw new Error(extractDockerError(retryErr));
            }
        }
        throw new Error(extractDockerError(firstErr));
    }
}

// Start a container
app.post("/api/containers/:id/start", async (req, res) => {
    const { id } = req.params;
    if (!isValidId(id)) {
        return res.status(400).json({ error: "Invalid container ID format" });
    }

    try {
        const result = await runDockerAction("start", id);
        res.json(result);
    } catch (error) {
        res.status(500).json({
            error: error.message
        });
    }
});

// Stop a container
app.post("/api/containers/:id/stop", async (req, res) => {
    const { id } = req.params;
    if (!isValidId(id)) {
        return res.status(400).json({ error: "Invalid container ID format" });
    }

    try {
        const result = await runDockerAction("stop", id);
        res.json(result);
    } catch (error) {
        res.status(500).json({
            error: error.message
        });
    }
});

// Restart a container
app.post("/api/containers/:id/restart", async (req, res) => {
    const { id } = req.params;
    if (!isValidId(id)) {
        return res.status(400).json({ error: "Invalid container ID format" });
    }

    try {
        const result = await runDockerAction("restart", id);
        res.json(result);
    } catch (error) {
        res.status(500).json({
            error: error.message
        });
    }
});

// Delete a container
app.post("/api/containers/:id/delete", async (req, res) => {
    const { id } = req.params;
    if (!isValidId(id)) {
        return res.status(400).json({ error: "Invalid container ID format" });
    }

    try {
        await exec("docker", ["rm", "-f", id]);
        res.json({ success: true, message: `Container ${id} deleted successfully` });
    } catch (error) {
        res.status(500).json({
            error: extractDockerError(error)
        });
    }
});

// Deploy a new container
app.post("/api/containers/deploy", async (req, res) => {
    const { name, image, port, env, restart } = req.body;
    if (!image || typeof image !== "string" || !/^[a-zA-Z0-9_\-./:]+$/.test(image.trim())) {
        return res.status(400).json({ error: "Invalid Docker image name" });
    }
    if (name && !isValidId(name.trim())) {
        return res.status(400).json({ error: "Invalid container name format" });
    }

    const args = ["run", "-d"];
    if (name && name.trim()) args.push("--name", name.trim());
    if (restart && ["always", "unless-stopped", "on-failure", "no"].includes(restart)) {
        args.push("--restart", restart);
    } else {
        args.push("--restart", "unless-stopped");
    }
    if (port && typeof port === "string" && port.trim()) {
        const cleanPort = port.trim();
        if (/^(\d{1,5}:)?\d{1,5}(\/(tcp|udp))?$/.test(cleanPort)) {
            args.push("-p", cleanPort);
        } else {
            return res.status(400).json({ error: "Invalid port mapping format (e.g. 8081:80)" });
        }
    }
    if (env && typeof env === "string" && env.trim()) {
        const envVars = env.split(",").map(e => e.trim()).filter(Boolean);
        for (const ev of envVars) {
            if (/^[a-zA-Z_][a-zA-Z0-9_]*=.*$/.test(ev)) {
                args.push("-e", ev);
            }
        }
    }
    args.push(image.trim());

    try {
        const { stdout } = await exec("docker", args);
        const containerId = stdout.trim().slice(0, 12);
        res.json({
            success: true,
            message: `Container ${name || containerId} successfully deployed!`,
            containerId
        });
    } catch (error) {
        res.status(500).json({
            error: extractDockerError(error),
            details: error.message
        });
    }
});

// Execute command inside a container
app.post("/api/containers/:id/exec", async (req, res) => {
    const { id } = req.params;
    const { command } = req.body;
    if (!isValidId(id)) return res.status(400).json({ error: "Invalid container ID format" });
    if (!command || typeof command !== "string" || !command.trim()) {
        return res.status(400).json({ error: "Command cannot be empty" });
    }

    try {
        const { stdout, stderr } = await exec("docker", ["exec", id, "sh", "-c", command.trim()]);
        const output = (stdout || "") + (stderr ? "\n" + stderr : "");
        res.json({ success: true, output: output.trim() || "(No output returned)" });
    } catch (error) {
        const cleanErr = error.stderr || error.stdout || error.message || "Execution error";
        res.json({ success: false, output: cleanErr.trim() });
    }
});

// Query Docker disk and storage usage
app.get("/api/system/disk-usage", async (req, res) => {
    try {
        const { stdout } = await exec("docker", ["system", "df", "--format", "{{json .}}"]);
        const items = stdout.trim() ? stdout.trim().split("\n").map(line => {
            try { return JSON.parse(line); } catch (e) { return null; }
        }).filter(Boolean) : [];
        res.json(items);
    } catch (error) {
        res.status(500).json({
            error: "Unable to query Docker disk usage",
            details: error.message
        });
    }
});

// Reclaim disk space by pruning unused Docker resources
app.post("/api/system/prune", async (req, res) => {
    try {
        const { stdout } = await exec("docker", ["system", "prune", "-f"]);
        const lines = stdout.trim().split("\n");
        const reclaimedLine = lines.find(l => l.toLowerCase().includes("reclaimed space")) || "Prune completed";
        res.json({
            success: true,
            message: reclaimedLine,
            output: stdout.trim()
        });
    } catch (error) {
        res.status(500).json({
            error: extractDockerError(error)
        });
    }
});

// Backend homepage / API index
app.get("/", (req, res) => {
    res.send(`
        <!DOCTYPE html>
        <html>
        <head><title>IntraFlow API</title><style>body{font-family:sans-serif;background:#0c1120;color:#e2e8f0;padding:40px;line-height:1.6}a{color:#38bdf8}code{background:#1e293b;padding:2px 6px;border-radius:4px}</style></head>
        <body>
            <h1>🚀 IntraFlow Infrastructure Management API</h1>
            <p>Status: <strong>Active and Operational</strong></p>
            <h3>Available Endpoints:</h3>
            <ul>
                <li><code>GET /api/health</code> - Health and uptime</li>
                <li><code>GET /api/system/info</code> - Docker host & engine information</li>
                <li><code>GET /api/containers</code> - All containers list</li>
                <li><code>GET /api/stats</code> - Current resource metrics</li>
                <li><code>GET /api/containers/:id/inspect</code> - Container details</li>
                <li><code>GET /api/containers/:id/logs</code> - Recent container logs</li>
                <li><code>POST /api/containers/:id/start</code> - Start container</li>
                <li><code>POST /api/containers/:id/stop</code> - Stop container</li>
                <li><code>POST /api/containers/:id/restart</code> - Restart container</li>
            </ul>
        </body>
        </html>
    `);
});

app.listen(PORT, "0.0.0.0", () => {
    console.log(`Infrastructure API running at http://localhost:${PORT}`);
});
