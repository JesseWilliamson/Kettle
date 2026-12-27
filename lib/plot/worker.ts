// Works the plot out off the page, so that nothing typed can hold it up.
import { answer, handedOver, type Answer, type Ask } from "./ask";
import { Engine } from "./engine";

const scope = self as unknown as {
  addEventListener(type: "message", fn: (e: MessageEvent<Ask>) => void): void;
  postMessage(message: Answer, transfer: Transferable[]): void;
};
const engine = new Engine();
scope.addEventListener("message", ({ data }) => {
  const said = answer(engine, data);
  scope.postMessage(said, handedOver(said));
});
