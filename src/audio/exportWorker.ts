/// <reference lib="webworker" />
// Web Worker de módulo: toca el loop y lo codifica sin frenar la interfaz. Ver exportClient.ts.
import { type ExportRequest, runExport } from './exportRun';

const scope = globalThis as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = (event: MessageEvent<ExportRequest>) => {
  void runExport(event.data, (message, transfer) => scope.postMessage(message, transfer ?? []));
};
