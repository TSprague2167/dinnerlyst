import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseIngredientLine, recipeIngredientModel, ingredientMatchKey } from '../src/ingredientModel.js'
import { buildShoppingList, rebuildShoppingList, isShoppingItemVisible, isShoppingItemChecked } from '../src/shoppingList.js'
import { pantryHasIngredient } from '../src/pantry.js'
const fixture=JSON.parse(readFileSync(new URL('./fixtures/ingredient-stabilization.json',import.meta.url)))
const visible=items=>Object.values(items).flat().filter(isShoppingItemVisible)
const plan=ingredients=>[{day:'Monday',meal:{id:1,ingredients,instructions:'Original instructions.'}}]
const ambiguous=new Set([1,6,11,16])
test('bounded stabilization resolves definite audit requirements and retains four ambiguous sources',()=>{
  for(const [index,{source}]of fixture.issues.entries()){
    const models=recipeIngredientModel({ingredients:[source]})
    assert.ok(models.every(m=>m.source.text||m.source.parentText),source)
    if(ambiguous.has(index))assert.equal(models[0].kind,'unresolved',source)
    else assert.ok(models.every(m=>m.kind==='ingredient'),source)
    if(!ambiguous.has(index))assert.ok(visible(buildShoppingList(plan([source]))).length>0,source)
  }
})
test('herb aisle selection does not change unknown form or match it to fresh/dried herbs',()=>{
  for(const herb of ['parsley','dill','chives','basil','oregano']){
    const model=parseIngredientLine(herb)
    assert.equal(model.form.state,'unknown');assert.equal(model.category,'Produce')
    assert.equal(pantryHasIngredient('fresh '+herb,[herb]),false)
    assert.equal(pantryHasIngredient('dried '+herb,[herb]),false)
  }
})
test('supported spelling variants share identity, preserving source text and quantities',()=>{
  const original='Kiebalsa',model=parseIngredientLine(original)
  assert.equal(model.identity,'kielbasa');assert.equal(model.source.text,original);assert.equal(model.category,'Meat')
  assert.equal(pantryHasIngredient(original,['kielbasa']),true)
  assert.equal(ingredientMatchKey(parseIngredientLine('smoked Kiebalsa')),ingredientMatchKey(parseIngredientLine('smoked kielbasa')))
})
test('pints are an explicit US volume unit, never part of a tomato count',()=>{
  const source='1 pint cherry tomatoes',model=parseIngredientLine(source)
  assert.equal(model.identity,'cherry tomato');assert.equal(model.unit,'pint')
  assert.equal(model.source.text,source)
  const items=visible(buildShoppingList(plan([source,'2 cups cherry tomatoes'])))
  assert.equal(items.length,1);assert.equal(items[0].comparison.baseQuantity,'192/1')
  assert.equal(visible(buildShoppingList(plan([source,'100 g cherry tomatoes']))).length,2)
})
test('package count, count nouns and preparation do not invent ingredient amounts',()=>{
  const cases=[['6 (4-oz.) boneless, skinless chicken thighs','6','chicken thigh'],['3 garlic cloves, grated on a microplane','3','garlic'],['1 lemon, zested and juiced','1','lemon'],['2 romaine lettuce hearts, chopped (about 10 cups)','2','romaine lettuce heart'],['8 thin bone-in breakfast pork chops','8','thin bone-in breakfast pork chop'],['6 hot dog buns','6','hot dog bun']]
  for(const [source,n,identity]of cases){const m=parseIngredientLine(source);assert.equal(m.kind,'ingredient',source);assert.equal(m.quantity.numerator,n,source);assert.ok(m.identity.endsWith(identity),source);assert.equal(m.source.text,source)}
})
test('explicit quantified plus ingredients split losslessly; optional extra quantities stay unspecified',()=>{
  const source='1 canned chipotle chile pepper, chopped, plus 1 tablespoon adobo sauce'
  const models=recipeIngredientModel({ingredients:[source]})
  assert.equal(models.length,2);assert.equal(models[0].quantity.numerator,'1');assert.equal(models[1].unit,'tbsp')
  assert.ok(models.every(m=>m.source.parentText===source))
  assert.equal(visible(buildShoppingList(plan([source]))).length,2)
  const salt=visible(buildShoppingList(plan(['1 tbsp. kosher salt, plus more to taste'])))[0]
  assert.ok(salt.label.includes('plus more to taste'));assert.equal(salt.comparison.baseQuantity,'3/1')
})
test('unmatched parentheses never guess boundaries or discard embedded source text',()=>{
  const source=fixture.issues[1].source,model=recipeIngredientModel({ingredients:source})
  assert.equal(model.length,1);assert.equal(model[0].kind,'unresolved')
  assert.equal(model[0].source.text,source)
})
test('legacy typo checks and removal markers survive canonical correction without changing other food',()=>{
  const meals=plan(['Kiebalsa','rice']),prior=buildShoppingList(meals)
  const sausage=visible(prior).find(i=>i.label.includes('kielbasa'))
  sausage.key='kiebalsa (1)';sausage.label='kiebalsa (1)';sausage.comparison.identity='kiebalsa'
  let next=rebuildShoppingList(prior,meals,meals)
  assert.equal(isShoppingItemChecked(visible(next).find(i=>i.label.includes('kielbasa')),['kiebalsa (1)']),true)
  sausage.userRemoved=true;next=rebuildShoppingList(prior,meals,meals)
  assert.deepEqual(visible(next).map(i=>i.label),['rice (1)'])
})
test('additive expansion never treats an example, alternative or broken parenthesis as definite groceries',()=>{
  for(const source of ['1 cup milk (or cream plus 1 tbsp butter)','1 cup milk ((plus 1 tbsp butter)','1 cup milk)','1 cup milk or cream plus 1 tbsp butter']){
    const models=recipeIngredientModel({ingredients:[source]})
    assert.equal(models.length,1,source);assert.equal(models[0].kind,'unresolved',source)
    assert.equal(models[0].source.text,source)
  }
  assert.equal(parseIngredientLine('constructor').identity,'constructor')
})
test('pints preserve preparation context and do not claim imperial-unit conversion',()=>{
  assert.equal(parseIngredientLine('1 imperial pint cherry tomatoes').kind,'unresolved')
  assert.equal(visible(buildShoppingList(plan(['1 pint grated parmesan cheese','2 cups shredded parmesan cheese']))).length,2)
  const rows=recipeIngredientModel({structured_ingredients:[{amount:'1',unit:'pint',ingredient:'cherry tomatoes'}]})
  assert.equal(rows[0].unit,'pint');assert.equal(rows[0].identity,'cherry tomato')
})
test('source-fruit juice counts stay separate from whole fruit and bottled juice volumes',()=>{
  const source='Juice of 1 lime, plus wedges for serving',model=parseIngredientLine(source)
  assert.equal(model.form.part,'juice');assert.equal(model.quantityBasis,'source-fruit');assert.equal(model.quantity.numerator,'1')
  const items=visible(buildShoppingList(plan([source,'1 whole lime','1 tbsp lime juice'])))
  assert.equal(items.length,3)
  assert.ok(items.some(i=>i.label==='1 lime for juice — plus wedges for serving'))
  assert.equal(visible(buildShoppingList(plan(['Juice of 2 oranges'])))[0].label,'2 oranges for juice')
  assert.equal(parseIngredientLine('oregano powder').category,'Pantry')
  assert.equal(parseIngredientLine('oregano powder').form.state,'unknown')
})
test('known count bases are consistent across inline and structured recipe adapters',()=>{
  const inline=recipeIngredientModel({ingredients:['6 hot dogs']})[0]
  const structured=recipeIngredientModel({structured_ingredients:[{amount:'6',unit:'',ingredient:'hot dogs'}]})[0]
  assert.equal(structured.unit,inline.unit);assert.equal(structured.name,inline.name)
  assert.equal(structured.quantity.numerator,inline.quantity.numerator)
  const original={amount:'',unit:'',ingredient:'1 canned chipotle chile pepper, chopped, plus 1 tablespoon adobo sauce',custom:{keep:true}}
  const models=recipeIngredientModel({structured_ingredients:[original]})
  assert.equal(models.length,2);assert.equal(models[0].unit,'whole');assert.equal(models[1].unit,'tbsp')
  assert.ok(models.every(m=>m.source.raw===original&&m.source.raw.custom.keep))
})
