/**
 * Runs the spike pages in headless Chrome (GPU on, no background throttling, throwaway
 * profile) and prints each page's RESULTS line. Needs the spike dev server and the API.
 *
 * SCREENSHOTS=<dir> saves the last frame of each page; SHOW_CONSOLE=1 echoes the page console.
 * node spikes/renderer/measure.ts [n=5000] [pages=three,cesium] [extra query, e.g. tiles=1&meshes=0]
 */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 9333;
const [n = "5000", pages = "three,cesium", extra = ""] = process.argv.slice(2);

const profile = mkdtempSync(join(tmpdir(), "groma-spike-"));
const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    "--window-size=1920,1080",
    "--use-angle=metal",
    "--ignore-gpu-blocklist",
    "--enable-precise-memory-info",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    "--no-first-run",
    "--no-default-browser-check",
    "about:blank",
  ],
  { stdio: "ignore" },
);

try {
  const target = await retry(async () => {
    const list = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()) as {
      type: string;
      webSocketDebuggerUrl: string;
    }[];
    const page = list.find((t) => t.type === "page");
    if (page === undefined) throw new Error("no page target yet");
    return page;
  });
  const cdp = await connect(target.webSocketDebuggerUrl);
  const evaluate = async (expression: string) =>
    (
      (await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }))
        .result as { value: unknown }
    ).value;

  await cdp("Runtime.enable");
  for (const page of pages.split(",")) {
    await cdp("Page.navigate", { url: `http://localhost:4320/${page}.html?n=${n}&${extra}` });
    const started = Date.now();
    let text = "";
    while (!text.includes("RESULTS") && Date.now() - started < 180_000) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      text = String(
        (await evaluate("document.getElementById('results')?.textContent ?? ''")) ?? "",
      );
    }
    const gpu = await evaluate(
      "(() => { const c = document.createElement('canvas').getContext('webgl2'); const d = c.getExtension('WEBGL_debug_renderer_info'); return d ? c.getParameter(d.UNMASKED_RENDERER_WEBGL) : 'unknown'; })()",
    );
    if (process.env.SCREENSHOTS) {
      const shot = await cdp("Page.captureScreenshot", { format: "png" });
      writeFileSync(
        join(process.env.SCREENSHOTS, `${page}.png`),
        Buffer.from(String(shot.data), "base64"),
      );
    }
    console.log(`# ${page} (${gpu})`);
    console.log(text.split("\n").find((line) => line.startsWith("RESULTS")) ?? `TIMEOUT\n${text}`);
  }
} finally {
  const exited = new Promise((resolve) => chrome.once("exit", resolve));
  chrome.kill();
  await exited; // Chrome writes to its cache until it exits
  rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
}

async function retry<T>(attempt: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await attempt();
    } catch (error) {
      if (i > 50) throw error;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
}

async function connect(url: string) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  let id = 0;
  const pending = new Map<number, (result: Record<string, unknown>) => void>();
  socket.onmessage = (event) => {
    const message = JSON.parse(String(event.data)) as {
      id?: number;
      method?: string;
      params?: { args?: { value?: unknown; description?: string }[] };
      result?: Record<string, unknown>;
    };
    if (message.id !== undefined) pending.get(message.id)?.(message.result ?? {});
    else if (process.env.SHOW_CONSOLE && message.method === "Runtime.consoleAPICalled") {
      console.log("console:", message.params?.args?.map((a) => a.value ?? a.description).join(" "));
    }
  };
  return (method: string, params: Record<string, unknown> = {}) =>
    new Promise<Record<string, unknown>>((resolve) => {
      pending.set(++id, resolve);
      socket.send(JSON.stringify({ id, method, params }));
    });
}
