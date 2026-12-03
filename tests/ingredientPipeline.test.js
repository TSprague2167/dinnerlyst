import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildShoppingList, isShoppingItemVisible } from '../src/shoppingList.js'
import { getIngredientRows } from '../src/ingredients.js'
import { pantryHasIngredient } from '../src/pantry.js'
const corpus=JSON.parse(readFileSync(new URL('./fixtures/ingredient-corpus.json',import.meta.url)))
const list=recipe=>Object.values(buildShoppingList([{day:'Monday',meal:recipe}])).flat().filter(isShoppingItemVisible)

test('observed decimal cup and abbreviated fractional cup total exactly without reimport',()=>{
  const items=list({ingredients:corpus.parmesan})
  assert.equal(items.length,1)
  assert.equal(items[0].label,'7/12 cup grated parmesan cheese')
})
test('stored legacy preparation clauses do not become groceries',()=>{
  const recipe={ingredients:corpus.legacy},before=structuredClone(recipe)
  const items=list(recipe)
  assert.ok(items.length>=10,'actual foods must not disappear')
  for(const phrase of ['cut into 1-inch strips','or to taste','for garnish'])assert.equal(items.some(i=>i.label===phrase+' (1)'),false)
  assert.deepEqual(recipe,before)
})
test('Pantry uses the same complete-line parsing as shopping',()=>{
  for(const text of corpus.parmesan)assert.equal(pantryHasIngredient(text,['grated parmesan cheese']),true,text)
  assert.equal(pantryHasIngredient('salt to taste',['salt']),true)
  assert.equal(pantryHasIngredient('dried oregano',['oregano']),false)
  assert.equal(pantryHasIngredient('fresh oregano',['oregano']),false)
})
test('real JSON-LD formats retain all ingredient requirements and source rows',()=>{
  const recipe={ingredients:corpus.publicJsonLd}
  assert.equal(getIngredientRows(recipe).length,corpus.publicJsonLd.length)
  assert.equal(list(recipe).length,corpus.publicJsonLd.length)
})

import { parseIngredientLine, recipeIngredientModel, ingredientMatchKey } from '../src/ingredientModel.js'
import { exactQuantity, quantitySignature, canonicalUnit } from '../src/ingredientUnits.js'
import { rebuildShoppingList, isShoppingItemChecked, shoppingCheckIdentities, removeShoppingItem, restoreRemovedShoppingItems } from '../src/shoppingList.js'
import { buildPreviewV1ShoppingList } from '../src/shoppingPreviewV1.js'
import { getPantryRecipeMatch } from '../src/pantry.js'
const all=shopping=>Object.values(shopping).flat()
const visible=shopping=>all(shopping).filter(isShoppingItemVisible)
const meals=ingredients=>[{day:'Monday',meal:{id:1,name:'Observed formats',ingredients}}]

test('Unicode, mixed, decimal and abbreviated quantities have exact JSON-safe values',()=>{
  for(const [source,expected] of [['1½','3/2'],['½','1/2'],['.25','1/4'],['1 1/3','4/3'],['⅔','2/3'],['0.33333334326744','4166666790843/12500000000000']]) {
    assert.equal(quantitySignature(exactQuantity(source)),expected,source)
  }
  const parsed=parseIngredientLine('1½ cups all-purpose flour')
  assert.equal(parsed.kind,'ingredient');assert.equal(parsed.unit,'cup');assert.equal(quantitySignature(parsed.quantity),'3/2')
  assert.doesNotThrow(()=>JSON.stringify(parsed))
  assert.equal(canonicalUnit('T.'),'tbsp');assert.equal(canonicalUnit('t.'),'tsp');assert.equal(canonicalUnit('fl. oz.'),'fl oz')
})
test('packages retain count, contents, original text and meaningful preparation',()=>{
  const source='1 (14.5 ounce) can diced tomatoes, undrained',model=parseIngredientLine(source)
  assert.equal(model.kind,'ingredient');assert.equal(model.unit,'can');assert.equal(model.form.state,'canned')
  assert.equal(quantitySignature(model.package.quantity),'29/2');assert.equal(model.package.unit,'oz')
  assert.equal(model.source.text,source);assert.ok(model.preparation.includes('diced'));assert.ok(model.notes.includes('undrained'))
  const items=list({ingredients:[source,'1 (28 ounce) can diced tomatoes, undrained','1 (14.5 ounce) can whole tomatoes']})
  assert.equal(items.length,3,'different package sizes/preparations must not be guessed equivalent')
})
test('unquantified foods survive while definite notes are accounted for without groceries',()=>{
  const source=['salt to taste','for garnish','grated parmesan cheese','cut into 1-inch strips','fresh parsley, for garnish']
  const models=recipeIngredientModel({ingredients:source})
  assert.equal(models.length,source.length)
  assert.deepEqual(models.map(m=>m.kind),['ingredient','note','ingredient','note','ingredient'])
  assert.equal(models[1].parentIndex,0);assert.equal(models[3].parentIndex,2)
  const items=list({ingredients:source})
  assert.equal(items.length,3)
  assert.ok(items.some(i=>i.label.includes('salt')&&i.comparison.quantityKind==='unspecified'))
})
test('unknown, fresh, dried, ground and powdered forms are never silently equated',()=>{
  for(const variants of [['oregano','fresh oregano','dried oregano'],['garlic','garlic powder'],['lemon','lemon juice','lemon zest'],['rice','cooked rice'],['black pepper','ground black pepper']]) {
    assert.equal(new Set(variants.map(s=>ingredientMatchKey(parseIngredientLine(s)))).size,variants.length)
  }
  const m=parseIngredientLine('oregano');assert.equal(m.form.state,'unknown')
  assert.equal(pantryHasIngredient('dried oregano',['oregano']),false)
  assert.equal(pantryHasIngredient('lemon juice',['whole lemons']),false)
})
test('measurement-sensitive preparation prevents false volume merging',()=>{
  const items=list({ingredients:['1 cup grated parmesan cheese','1 cup shredded parmesan cheese','2 tbsp grated parmesan cheese']})
  assert.equal(items.length,2)
  assert.ok(items.some(i=>i.label==='54 tsp grated parmesan cheese'))
})
test('ranges add bounds and never become an exact invented quantity',()=>{
  const items=list({ingredients:['1–2 lemons','1-2 whole lemons']})
  assert.equal(items.length,1);assert.equal(items[0].label,'2–4 lemons')
  assert.equal(items[0].comparison.quantityKind,'range')
})
test('malformed structured siblings and ambiguous alternatives are retained for review',()=>{
  const recipe={structured_ingredients:[{amount:'1',unit:'cup',ingredient:'rice',unrecognized:{keep:true}},null,{amount:2,ingredient:'butter',item:'oil'}],ingredients:'original fallback',instructions:'Never rewrite this.'}
  const snapshot=structuredClone(recipe),models=recipeIngredientModel(recipe)
  assert.deepEqual(models.map(m=>m.kind),['ingredient','unresolved','unresolved'])
  assert.equal(models[0].source.raw.unrecognized.keep,true)
  assert.equal(list(recipe).length,1)
  const generated=all(buildShoppingList([{meal:recipe}]))
  assert.equal(generated.filter(i=>i.needsReview).length,2)
  assert.deepEqual(recipe,snapshot)
  assert.equal(parseIngredientLine('2 tablespoons butter or olive oil').kind,'unresolved')
  assert.equal(parseIngredientLine('1/0 tsp salt').kind,'unresolved')
  assert.equal(parseIngredientLine('1 cup').kind,'unresolved')
  assert.equal(recipeIngredientModel({structured_ingredients:{unexpected:true},ingredients:['salt']}).length,2)
})
test('recommendations exclude notes but cannot claim readiness for unresolved requirements',()=>{
  const match=getPantryRecipeMatch({ingredients:['salt to taste','for garnish','2 tbsp butter or olive oil']},['salt'])
  assert.equal(match.totalCount,2);assert.equal(match.matchedCount,1);assert.equal(match.missingIngredients.length,1)
})
test('fragment checks cannot purchase real foods; historical ingredient checks still work',()=>{
  const oldMeals=[{meal:{id:1,structured_ingredients:[{amount:'',unit:'',ingredient:'1.5 pounds beef sirloin'},{amount:'',unit:'',ingredient:'cut into 1-inch strips'},{amount:'',unit:'',ingredient:'for garnish'}]}}]
  const previous=buildPreviewV1ShoppingList(oldMeals)
  const fragment=all(previous).find(i=>i.label==='cut into 1-inch strips (1)'),food=all(previous).find(i=>i.legacyGroups[0][0]==='1.5 pounds beef sirloin')
  let result=rebuildShoppingList(previous,oldMeals,oldMeals)
  assert.equal(visible(result).length,1)
  assert.equal(isShoppingItemChecked(visible(result)[0],[fragment.key,'for garnish (1)']),false)
  assert.equal(isShoppingItemChecked(visible(result)[0],[food.key]),true)
  for(let n=0;n<3;n++){result=rebuildShoppingList(JSON.parse(JSON.stringify(result)),oldMeals,oldMeals);assert.equal(isShoppingItemChecked(visible(result)[0],[food.key]),true)}
})
test('old assumed herb merge retains historical checks in review, not on separated forms',()=>{
  const plan=meals(['1 tbsp oregano','2 tsp dried oregano'])
  const previous=buildPreviewV1ShoppingList(plan),key=all(previous)[0].key
  const result=rebuildShoppingList(previous,plan,plan)
  assert.equal(visible(result).length,2)
  assert.equal(visible(result).some(i=>isShoppingItemChecked(i,[key])),false)
  const review=all(result).find(i=>i.needsReview)
  assert.ok(review);assert.equal(isShoppingItemChecked(review,[key]),true)
  const refreshed=rebuildShoppingList(JSON.parse(JSON.stringify(result)),plan,plan)
  assert.equal(all(refreshed).filter(i=>i.needsReview).length,1)
})
test('Parmesan legacy checks, removals and extras survive exact-fraction upgrade and Pantry refresh',()=>{
  const plan=meals(corpus.parmesan),old=buildPreviewV1ShoppingList(plan),checked=all(old).map(i=>i.key)
  old.Other.push({key:'manual:milk',label:'Milk for guests',extra:true})
  let current=rebuildShoppingList(old,plan,plan)
  const cheese=visible(current).find(i=>i.label.includes('parmesan'))
  assert.equal(isShoppingItemChecked(cheese,checked),true)
  assert.equal(isShoppingItemChecked(cheese,[checked[0]]),false)
  current=removeShoppingItem(current,cheese)
  for(let n=0;n<2;n++)current=rebuildShoppingList(JSON.parse(JSON.stringify(current)),plan,plan,['grated parmesan cheese'])
  current=rebuildShoppingList(current,plan,plan,[])
  assert.deepEqual(visible(current).map(i=>i.key),['manual:milk'])
  const restored=restoreRemovedShoppingItems(current,plan)
  assert.equal(visible(restored).length,2)
  assert.equal(isShoppingItemChecked(visible(restored).find(i=>i.label.includes('parmesan')),checked),true)
  assert.ok(shoppingCheckIdentities(visible(restored).find(i=>i.label.includes('parmesan'))).includes(checked[0]))
})
test('large and unusually precise quantities do not crash or silently become exact familiar fractions',()=>{
  const items=list({ingredients:['0.33333334326744 cup brown sugar',`${'9'.repeat(40)} grams rice`]})
  assert.equal(items.length,2)
  assert.ok(items.find(i=>i.label.includes('sugar')).label.startsWith('≈'))
  assert.ok(items.find(i=>i.label.includes('sugar')).comparison.baseQuantity!=='16/1')
})

import { addMissingShoppingItems, shoppingContainsIngredient } from '../src/shoppingList.js'
test('Add Missing preserves unresolved entries once as review, never as purchased groceries',()=>{
  const raw='2 tbsp butter or olive oil'
  let current=addMissingShoppingItems({},[raw,'for garnish'],[],[])
  assert.equal(visible(current).length,0)
  assert.equal(all(current).filter(i=>i.needsReview).length,1)
  assert.equal(shoppingContainsIngredient(current,raw),true)
  current=addMissingShoppingItems(current,[raw],[],[])
  assert.equal(all(current).length,1)
})
test('count-unit suffixes, optional of, and freshly-ground preparation use the general grammar',()=>{
  for(const [source,unit,name] of [['1 beef bouillon cube','cube','beef bouillon'],['2 garlic cloves','clove','garlic'],['½ cup of milk','cup','milk']]){
    const m=parseIngredientLine(source);assert.equal(m.kind,'ingredient',source);assert.equal(m.unit,unit);assert.equal(m.name,name)
  }
  assert.equal(ingredientMatchKey(parseIngredientLine('freshly ground black pepper')),ingredientMatchKey(parseIngredientLine('ground black pepper')))
  assert.equal(list({ingredients:['1 lemon, juiced']}).length,1)
})
test('unprovenanced historical removed labels retain their removal after regeneration and Restore works',()=>{
  const plan=meals(['2 cloves garlic']),old={Other:[{key:'garlic — 2 cloves',label:'garlic — 2 cloves',userRemoved:true}]}
  const rebuilt=rebuildShoppingList(old,plan,plan)
  assert.equal(visible(rebuilt).length,0)
  assert.equal(visible(restoreRemovedShoppingItems(rebuilt,plan)).length,1)
})
test('contradictory forms and unsupported preparation language remain visible for review',()=>{
  for(const raw of ['fresh dried oregano','lemon juice zest','plus more oil as needed','about 1 cup milk']){
    assert.equal(parseIngredientLine(raw).kind,'unresolved',raw)
    const items=all(buildShoppingList(meals([raw])))
    assert.equal(items[0].needsReview,true)
    assert.equal(items[0].label,raw)
  }
})
test('mass conversion is exact across compatible US/metric units without density assumptions',()=>{
  const item=list({ingredients:['1 pound ground beef','500 g ground beef']})[0]
  assert.equal(item.comparison.baseQuantity,'95359237/100000')
  assert.equal(list({ingredients:['1 pound ground beef','500 g ground beef']}).length,1)
  assert.equal(list({ingredients:['1 cup ground beef','500 g ground beef']}).length,2)
  assert.equal(parseIngredientLine('1 can diced tomatoes').category,'Pantry')
})
test('invalid optional source metadata is reviewable and does not erase otherwise valid cached ingredients',()=>{
  const models=recipeIngredientModel({ingredientSource:'unknown future data',ingredients:['salt']})
  assert.equal(models.length,2);assert.equal(models[0].kind,'unresolved');assert.equal(models[1].kind,'ingredient')
})

test('preview-observed food classes share categorization without losing dietary qualifiers',()=>{
  for(const [raw,category] of [['1 whole cucumber','Produce'],['2 eggs','Dairy'],['gluten-free rolled oats','Pantry'],['mayonnaise','Pantry'],['Dijon mustard','Pantry'],['sun-dried tomatoes','Pantry']]) {
    const model=parseIngredientLine(raw)
    assert.equal(model.kind,'ingredient',raw);assert.equal(model.category,category,raw)
    assert.equal(list({ingredients:[raw]})[0].category,category)
  }
  assert.equal(parseIngredientLine('gluten-free rolled oats').identity,'gluten-free rolled oats')
  assert.equal(pantryHasIngredient('gluten-free rolled oats',['rolled oats']),false)
})
test('form extraction preserves compound food names and meaningful independent forms',()=>{
  for(const raw of ['sun-dried tomatoes','freeze-dried strawberries','dry-roasted almonds','stone-ground mustard','fresh-cut spinach','cold-pressed olive oil']) {
    const model=parseIngredientLine(raw)
    assert.equal(model.kind,'ingredient',raw)
    assert.ok(model.name.includes(raw.replace(/tomatoes$/,'tomato')),raw)
    assert.equal(model.form.state,'unknown',raw)
    assert.equal(model.form.texture,'unknown',raw)
    assert.equal(model.source.text,raw)
  }
  assert.equal(parseIngredientLine('dried tomatoes').form.state,'dried')
  assert.equal(parseIngredientLine('ground mustard').form.texture,'ground')
  assert.notEqual(ingredientMatchKey(parseIngredientLine('sun-dried tomatoes')),ingredientMatchKey(parseIngredientLine('tomatoes')))
  assert.equal(list({ingredients:['1 tbsp sun-dried tomatoes','2 tablespoons sun-dried tomatoes']})[0].label,'3 tbsp sun-dried tomato')
})
test('actual requiring recipes exclude olive oil and garlic and restore them when Pantry changes',()=>{
  const plan=meals(['2 tablespoons olive oil','2 cloves garlic, minced','1 lemon','garlic powder','lemon juice'])
  const before=buildShoppingList(plan)
  const checked=visible(before).find(i=>i.label.includes('olive oil'))
  const hidden=rebuildShoppingList(before,plan,plan,['olive oil','garlic'])
  assert.equal(visible(hidden).length,3)
  assert.ok(visible(hidden).some(i=>i.label.includes('garlic powder')))
  const restored=rebuildShoppingList(hidden,plan,plan,[])
  assert.equal(visible(restored).length,5)
  assert.equal(isShoppingItemChecked(visible(restored).find(i=>i.label.includes('olive oil')),[checked.key]),true)
  const recommendation=getPantryRecipeMatch(plan[0].meal,['olive oil','garlic'])
  assert.equal(recommendation.matchedCount,2)
})
test('food-class precedence preserves compound categories rather than matching individual words',()=>{
  for(const [raw,category] of [['egg noodles','Pantry'],['cucumber sauce','Pantry'],['oat milk','Dairy'],['mustard greens','Produce'],['butter beans','Pantry'],['gluten-free all-purpose flour','Pantry']])assert.equal(parseIngredientLine(raw).category,category,raw)
})
test('correcting a compound identity preserves prior preview checks and removal markers',()=>{
  const plan=meals(['1 tbsp sun-dried tomatoes'])
  const previous=buildShoppingList(plan),old=visible(previous)[0]
  old.key='shopping:v1:'+JSON.stringify(['dried sun- tomato','tbsp','1'])
  old.label='1 tbsp dried sun- tomato';old.comparison.identity='dried sun- tomato'
  const restored=rebuildShoppingList(previous,plan,plan)
  assert.equal(visible(restored).length,1)
  assert.equal(isShoppingItemChecked(visible(restored)[0],[old.key]),true)
  old.userRemoved=true
  let removed=rebuildShoppingList(previous,plan,plan)
  assert.equal(visible(removed).length,0)
  removed=rebuildShoppingList(JSON.parse(JSON.stringify(removed)),plan,plan)
  assert.equal(visible(removed).length,0)
  assert.equal(visible(restoreRemovedShoppingItems(removed,plan)).length,1)
})
test('original failing beef fixture retains preparation notes without grocery rows or false purchased foods',()=>{
  const recipe={id:7,ingredients:corpus.legacy},models=recipeIngredientModel(recipe)
  for(const phrase of ['cut into 1-inch strips','or to taste','for garnish']) {
    assert.ok(models.some(m=>m.notes.includes(phrase)),phrase)
    assert.equal(list(recipe).some(i=>i.label.includes(phrase)),false,phrase)
  }
  const legacyPlan=meals(corpus.legacy.split(',').map(s=>s.trim()))
  const old=buildPreviewV1ShoppingList(legacyPlan)
  const fragments=all(old).filter(i=>['cut into 1-inch strips (1)','or to taste (1)','for garnish (1)'].includes(i.label))
  assert.equal(fragments.length,3)
  const upgraded=rebuildShoppingList(old,legacyPlan,meals(corpus.legacy))
  assert.equal(visible(upgraded).some(i=>isShoppingItemChecked(i,fragments.map(f=>f.key))),false)
  assert.equal(recipe.ingredients,corpus.legacy)
})
