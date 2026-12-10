import { readFile } from 'node:fs/promises'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import ts from 'typescript'
const source=await readFile(new URL('./src/diagnosticPresentation.ts',import.meta.url),'utf8')
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}})
const {deviation,elapsedSince,eventTitle}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputText).toString('base64'))
test('absolute deviations retain sign and handle zero baselines and categorical data',()=>{
  assert.equal(deviation(7,4),3);assert.equal(deviation(0,4),-4);assert.equal(deviation(5,0),5)
  assert.equal(deviation('open',1),null);assert.equal(deviation(null,1),null);assert.equal(deviation(1),null);assert.equal(deviation(NaN,1),null)
})
test('elapsed symptom time uses actual offsets and handles earlier or unknown events',()=>{
  assert.equal(elapsedSince('2026-07-08T00:00:00+08:00','2026-07-07T16:00:00Z'),'At initial abnormality')
  assert.equal(elapsedSince('2026-07-08T00:00:00+08:00','2026-07-09T02:15:00+08:00'),'1d 2h 15m after initial abnormality')
  assert.match(elapsedSince(undefined,'bad'),/unavailable/)
  assert.match(elapsedSince('2026-07-09T00:00:00Z','2026-07-08T00:00:00Z'),/Before/)
})
test('timeline titles name the measured symptom without inventing a root cause',()=>{
  const label=s=>s.replaceAll('_',' ')
  assert.equal(eventTitle({event:'abnormality_first_observed',signal_id:'motor_temperature'},label),'motor temperature · first abnormal reading')
  assert.equal(eventTitle({event:'abnormality_persists',signal_id:'flow_rate'},label),'flow rate · sustained abnormal readings')
  assert.equal(eventTitle({event:'maintenance_recorded'},label),'maintenance recorded')
})
