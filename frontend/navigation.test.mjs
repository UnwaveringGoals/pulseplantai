import { readFile } from 'node:fs/promises'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import ts from 'typescript'

const source=await readFile(new URL('./src/navigation.ts',import.meta.url),'utf8')
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}})
const {parseRoute,routeHash}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputText).toString('base64'))

test('equipment and incident context survives route round trips',()=>{
  const route={page:'overview',asset:'CL-01',incident:'CL-01:hydraulic_fault'}
  assert.deepEqual(parseRoute(routeHash(route)),route)
})
test('legacy links preserve the current equipment context',()=>{
  assert.equal(parseRoute('#insights','EP-01').asset,'EP-01')
  assert.equal(parseRoute('#equipment/LFT-01','EP-01').asset,'LFT-01')
  assert.equal(parseRoute('#unknown','CHL-01').page,'overview')
})
