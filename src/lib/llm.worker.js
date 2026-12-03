// Runs the on-device model (WebLLM, Apache-2.0) off the main thread so the app stays smooth.
import { WebWorkerMLCEngineHandler } from "@mlc-ai/web-llm";

const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (msg) => handler.onmessage(msg);
