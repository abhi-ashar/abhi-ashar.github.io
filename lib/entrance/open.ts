import { createStage, type Mode, type Size, type StageEvent, type ToStage } from "./stage";

/** Can a worker draw on the page by itself here? (Older Safari cannot, or not with WebGL.) */
function workersCanDraw() {
  try {
    return typeof Worker !== "undefined" && "transferControlToOffscreen" in HTMLCanvasElement.prototype && !!new OffscreenCanvas(1, 1).getContext("webgl2");
  } catch {
    return false;
  }
}

/** Puts the entrance into `host`, in a worker if possible, and reports what happens. */
export function openStage(host: HTMLElement, mode: Mode, tell: (event: StageEvent) => void) {
  const size = (): Size => ({ width: host.clientWidth, height: host.clientHeight, dpr: Math.min(2, window.devicePixelRatio || 1) });
  const waiting: { message: ToStage; transfer: Transferable[] }[] = [];
  let post: ((message: ToStage, transfer: Transferable[]) => void) | null = null;
  let close = () => {};
  let closed = false;

  const start = (useWorker: boolean) => {
    const [paper, tools] = [0, 1].map(() => document.createElement("canvas"));
    host.replaceChildren(paper, tools);
    const hear = (event: StageEvent) => {
      if (closed) return;
      if (event !== "alive") return tell(event);
      waiting.splice(0).forEach(({ message, transfer }) => post!(message, transfer));
    };
    if (useWorker) {
      const worker = new Worker(new URL("./stage.worker.ts", import.meta.url), { type: "module" });
      let alive = false;
      worker.onmessage = ({ data }: MessageEvent<StageEvent>) => {
        if (data === "alive") {
          alive = true;
          post = (message, transfer) => worker.postMessage(message, transfer);
        }
        hear(data);
      };
      worker.onerror = () => {
        if (alive || closed) return;
        worker.terminate();
        start(false); // could not load: draw on the page instead
      };
      const canvases = [paper.transferControlToOffscreen(), tools.transferControlToOffscreen()];
      worker.postMessage({ type: "start", paper: canvases[0], tools: canvases[1], mode, size: size() }, canvases);
      close = () => worker.terminate();
    } else {
      const events: StageEvent[] = [];
      const stage = createStage(paper, tools, mode, size(), (event) => events.push(event) && queueMicrotask(() => hear(events.shift()!)));
      post = (message) => stage.receive(message);
      close = () => stage.stop();
    }
  };
  start(workersCanDraw());

  const send = (message: ToStage, transfer: Transferable[] = []) => {
    if (post) post(message, transfer);
    else waiting.push({ message, transfer });
  };
  const onResize = () => send({ type: "size", size: size() });
  window.addEventListener("resize", onResize);
  return {
    send,
    close() {
      closed = true;
      window.removeEventListener("resize", onResize);
      close();
      host.replaceChildren();
    },
  };
}
