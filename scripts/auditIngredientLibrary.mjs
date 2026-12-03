// Offline audit only: accepts a locally exported recipe array, never connects to
// Supabase or changes records. Keep customer exports outside the repository.
// node scripts/auditIngredientLibrary.mjs export.json [baseline-classifier.mjs]
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { recipeIngredientModel, definitePreparation } from '../src/ingredientModel.js'
const [input,baselineFile]=process.argv.slice(2)
if(!input)throw new Error('Provide a local recipe JSON array; no network access is performed.')
const recipes=JSON.parse(readFileSync(input,'utf8'))
if(!Array.isArray(recipes))throw new Error('Expected a recipe array')
const baseline=baselineFile?(await import(pathToFileURL(resolve(baselineFile)))).ingredientCategory:null
const summary={recipes:recipes.length,lines:0,before:{},after:{},other:[],unresolved:[],cookingInputs:[],changedCategories:[],sourceWarnings:[],standalonePreparation:[]}
const increment=(table,key)=>{table[key]=(table[key]||0)+1}
for(const recipe of recipes)for(const model of recipeIngredientModel(recipe)){
  summary.lines++
  const row={recipe:recipe.name||String(recipe.id??''),source:model.source.text,identity:model.name||'',category:model.category,rule:model.classificationRule}
  const before=model.kind==='ingredient'?(baseline?baseline(model.identity,model.form):model.category):model.kind
  const after=model.kind==='ingredient'?(model.groceryRequired===false?'Cooking input':model.category):model.kind
  increment(summary.before,before);increment(summary.after,after)
  if(before!==after)summary.changedCategories.push({...row,before,after})
  if(model.kind==='unresolved')summary.unresolved.push({...row,reason:model.reason})
  else if(model.kind==='ingredient'&&model.groceryRequired===false)summary.cookingInputs.push(row)
  else if(model.kind==='ingredient'&&model.category==='Other')summary.other.push(row)
  if(definitePreparation(model.source.text))summary.standalonePreparation.push(row)
  let depth=0,unbalanced=false
  for(const ch of model.source.text){if(ch==='(')depth++;if(ch===')'&&--depth<0)unbalanced=true}
  if(depth!==0||unbalanced)summary.sourceWarnings.push({...row,warning:'Unbalanced source parentheses; do not guess missing boundaries.'})
  if(/^(?:pints?|quarts?|gallons?|bottles?)\b/i.test(model.identity))summary.sourceWarnings.push({...row,warning:'Possible unit retained in identity; requires source-format/unit review.'})
}
console.log(JSON.stringify(summary,null,2))
