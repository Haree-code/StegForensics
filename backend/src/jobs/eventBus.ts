import { EventEmitter } from 'node:events';
import type { AnalysisEventRecord } from '../repositories/analysis.repository.js';

class AnalysisEventBus extends EventEmitter {
  emitAnalysisEvent(event: AnalysisEventRecord): void {
    this.emit(`analysis:${event.analysisId}`, event);
  }

  subscribe(analysisId: string, listener: (event: AnalysisEventRecord) => void): () => void {
    const channel = `analysis:${analysisId}`;
    this.on(channel, listener);
    return () => {
      this.off(channel, listener);
    };
  }
}

export const analysisEventBus = new AnalysisEventBus();
analysisEventBus.setMaxListeners(200);
