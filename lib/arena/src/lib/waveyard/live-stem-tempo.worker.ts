import { timeStretchPlanar, type TimeStretchMapPoint } from "./elastic";

type StretchRequest = {
  left: ArrayBuffer;
  right?: ArrayBuffer;
  ratio: number;
  sampleRate: number;
  timeMap?: TimeStretchMapPoint[];
  fittedBass?: boolean;
};

type StretchResponse =
  | { left: ArrayBuffer; right: ArrayBuffer }
  | { error: string };

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<StretchRequest>) => void) | null;
  postMessage: (message: StretchResponse, transfer: Transferable[]) => void;
};

workerScope.onmessage = ({ data }) => {
  try {
    const left = new Float32Array(data.left);
    const right = data.right ? new Float32Array(data.right) : null;
    if (left.length === 0 || (right && left.length !== right.length)) {
      throw new Error("The donor stem has invalid channel data.");
    }
    const [outputLeft, outputRight] = timeStretchPlanar(
      left,
      right,
      data.ratio,
      data.sampleRate,
      data.timeMap,
      data.fittedBass ? "bass" : "fast",
    );
    workerScope.postMessage(
      { left: outputLeft.buffer as ArrayBuffer, right: outputRight.buffer as ArrayBuffer },
      [outputLeft.buffer, outputRight.buffer],
    );
  } catch (error) {
    workerScope.postMessage(
      { error: error instanceof Error ? error.message : "Live tempo matching failed." },
      [],
    );
  }
};
