import {readFile} from 'node:fs/promises'
import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import ts from 'typescript'
const src=await readFile(new URL('./src/liveTwin.ts',import.meta.url),'utf8')
const output=ts.transpileModule(src,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText
const {telemetryState}=await import('data:text/javascript;base64,'+Buffer.from(output).toString('base64'))
const now=Date.parse('2026-12-10T00:00:00Z')
const reading=seconds=>new Date(now-seconds*1000).toISOString()
test('fresh, delayed and stale telemetry follow measured cadence without zero substitution',()=>{
  assert.equal(telemetryState({now,lastMeasurement:reading(10),lastSuccess:now,interval:15}).label,'Receiving telemetry')
  assert.equal(telemetryState({now,lastMeasurement:reading(30),lastSuccess:now,interval:15}).label,'Delayed')
  assert.equal(telemetryState({now,lastMeasurement:reading(46),lastSuccess:now,interval:15}).stale,true)
  assert.equal(telemetryState({now,lastMeasurement:null,lastSuccess:now}).stale,true)
})
test('fetch failure pauses cached readings and a successful reconnect restores freshness',()=>{
  assert.equal(telemetryState({now,lastMeasurement:reading(5),lastSuccess:now,error:true}).stale,true)
  assert.equal(telemetryState({now,lastMeasurement:reading(5),lastSuccess:now-60000}).stale,true)
  assert.equal(telemetryState({now,lastMeasurement:reading(1),lastSuccess:now}).stale,false)
})
test('historical replay compares measurement time to playhead while retaining transport freshness',()=>{
  const old='2026-07-08T00:00:00Z'
  assert.equal(telemetryState({now,lastMeasurement:old,lastSuccess:now,replayAt:old,interval:3600}).label,'Synthetic replay')
  assert.equal(telemetryState({now,lastMeasurement:old,lastSuccess:now-60000,replayAt:old,interval:3600}).stale,true)
  assert.equal(telemetryState({now,lastMeasurement:old,lastSuccess:now,replayAt:'2026-07-08T04:00:00Z',interval:3600}).stale,true)
})
