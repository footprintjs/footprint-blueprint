import { FlowChartBuilder } from 'footprintjs';
import type { Run } from './types.js';
import { lookup } from './lookup/index.js';
import { authorize } from './authorize/index.js';
import { invoke, refuse } from './invoke/index.js';

export function simulatorChart<T>(run: Run<T>) {
  return new FlowChartBuilder()
    .start('Find registered sample', lookup(run), 'practice-lookup')
    .addDeciderFunction('Is this case registered?', authorize, 'practice-route')
    .addFunctionBranch('run', 'Run the local operation once', invoke(run))
    .addFunctionBranch('refuse', 'Leave the application untouched', refuse)
    .end()
    .setLogger({ info() {}, log() {}, warn() {}, error() {}, debug() {} })
    .build();
}
