import { createStage, type Mode, type Size, type ToStage } from "./stage";

type Start = { type: "start"; paper: OffscreenCanvas; tools: OffscreenCanvas; mode: Mode; size: Size };

let stage: ReturnType<typeof createStage> | null = null;
self.onmessage = ({ data }: MessageEvent<Start | ToStage>) => {
  if (data.type === "start") stage = createStage(data.paper, data.tools, data.mode, data.size, (event) => self.postMessage(event));
  else stage?.receive(data);
};
