import test from 'node:test'
import assert from 'node:assert/strict'
import {modelNames, selectedModels} from '../site/model-files.js'
const inputs=()=>modelNames.map(name=>new File(['fixture'],name))
test('all five local files retained without reading or copying',()=>{
 const files=inputs(), result=selectedModels([...files,new File(['x'],'README')])
 for(const file of files)assert.equal(result[file.name],file)
})
test('missing, empty and duplicate files are rejected',()=>{
 const files=inputs()
 assert.throws(()=>selectedModels(files.slice(1)),/不足：gemma4.gguf/)
 assert.throws(()=>selectedModels([...files.slice(1),new File([],'gemma4.gguf')]),/空のファイル/)
 assert.throws(()=>selectedModels([...files,files[0]]),/複数/)
})
