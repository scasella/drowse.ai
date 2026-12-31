import { ensure } from "../../../lib/witness/metrics";
import type { ResearchContext } from "./browserVerify";

export function lastContent(ids: number[], skip?: ReadonlySet<number>) {
  let i = ids.length-1;
  while (i > 0 && skip?.has(ids[i])) i--;
  return i;
}

export async function capturePositions(ctx: ResearchContext, inputIds: number[], positions: number[], layers: number[]) {
  const runtime = ctx.runtime;
  ctx.signal.throwIfAborted();
  ensure(runtime.capturePreparedPositions && inputIds.length && inputIds.length <= runtime.maxSequence,
    "Expected nonempty input within the capture context");
  const result = await runtime.capturePreparedPositions({ inputIds, position: positions[0] }, positions, layers);
  const { hiddenSize: width, values, layerCount } = result;
  ensure(result.positionCount === positions.length && width > 0 && values.length === layerCount*width*positions.length,
    "Unexpected residual shape");
  return positions.map((_, i) => Object.fromEntries(layers.map((layer,j) => {
    const offset = ((layerCount === layers.length ? j : layer)*positions.length + i)*width;
    return [layer, values.subarray(offset,offset+width)];
  })));
}

export async function captureText(ctx: ResearchContext, text: string, layers: number[]) {
  const ids = ctx.runtime.tokenize(text);
  return (await capturePositions(ctx, ids, [lastContent(ids, ctx.runtime.contentSkipIds)], layers))[0];
}
