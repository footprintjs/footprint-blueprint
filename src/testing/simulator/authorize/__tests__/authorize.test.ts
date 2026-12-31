import { expect, it } from 'vitest';
import { FlowChartExecutor } from 'footprintjs';
import { simulatorChart } from '../../chart.js';
it('records both decisions without exposing any returned data', async () => {
  for (const registered of [false, true]) {
    const executor = new FlowChartExecutor(simulatorChart(registered ? { port: () => 'PRIVATE_RESULT' } : {}));
    executor.enableNarrative();
    await executor.run();
    const text = JSON.stringify([executor.getSnapshot(), executor.getNarrativeEntries()]);
    expect(text).toContain('practice-route');
    expect(text).toContain(registered ? 'Run the local operation once' : 'Leave the application untouched');
    expect(text).not.toContain('PRIVATE_RESULT');
  }
});
