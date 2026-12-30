import {chooseModels} from './model-files.js'
import {Wllama} from './lib/engine.js'

export function selectFiles(){
 const runtime=new Wllama({default:new URL('./lib/wllama.wasm',import.meta.url).href})
 return chooseModels(document,runtime.modelManager)
}
