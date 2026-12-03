import test from 'node:test'
import assert from 'node:assert/strict'
import { ingredientClassification } from '../src/ingredientCategories.js'
import { parseIngredientLine, recipeIngredientModel, ingredientMatchKey } from '../src/ingredientModel.js'
import { buildShoppingList, rebuildShoppingList, isShoppingItemVisible, isShoppingItemChecked, addMissingShoppingItems, removeShoppingItem, restoreRemovedShoppingItems } from '../src/shoppingList.js'
import { getPantryRecipeMatch, pantryHasIngredient } from '../src/pantry.js'
const all=list=>Object.values(list).flat()
const visible=list=>all(list).filter(isShoppingItemVisible)
const plan=ingredients=>[{day:'Monday',meal:{id:1,ingredients,instructions:'Use the water to cook. Keep the original instructions.'}}]

test('library audit food classes cover real recipe formats and dietary-qualified identities',()=>{
  const classes={
    Produce:['1 tbsp fresh ginger','1 cup corn','2 whole Roma tomatoes','1.5 lb baby potatoes','4 whole bell peppers','3 stalks celery','1.5 lb asparagus','1 cup peas','1 lb Brussels sprouts','green beans','mustard greens','1 whole cucumber'],
    Pantry:['1/4 tsp. cayenne pepper','0.33 cup coconut aminos','1 tbsp honey','Panko Breadcrumbs','dry rub','2 cups salsa verde','12 oz spaghetti','0.5 cup Kalamata olives','0.25 tsp red pepper flakes','1/4 c. white wine','gluten-free rolled oats','mayonnaise','Dijon mustard','sun-dried tomatoes','fish sauce','chicken stock','beef bouillon','coconut oil','peanut butter','baking powder','ground ginger','ground cloves','canned coconut milk','chili','split peas','green bean sauce','mustard greens dressing'],
    Meat:['4 fillets cod','brisket','kielbasa','ground turkey','hot dogs','shrimp','lamb'],
    Dairy:['2 eggs','ricotta','cheddar','oat milk','unsalted butter'],
  }
  for(const [category,lines]of Object.entries(classes))for(const line of lines){
    const model=parseIngredientLine(line)
    assert.equal(model.kind,'ingredient',line)
    assert.equal(model.category,category,line)
    assert.equal(model.source.text,line)
  }
  assert.equal(parseIngredientLine('gluten-free rolled oats').name,'gluten-free rolled oats')
  assert.notEqual(ingredientMatchKey(parseIngredientLine('gluten-free rolled oats')),ingredientMatchKey(parseIngredientLine('rolled oats')))
})

test('Other remains honest while herb aisle selection preserves unknown form',()=>{
  for(const name of ['smoker pellets','unidentified ingredient'])assert.equal(parseIngredientLine(name).category,'Other',name)
  for(const herb of ['parsley','dill','chives','basil']){
    assert.equal(parseIngredientLine('fresh '+herb).category,'Produce')
    assert.equal(parseIngredientLine('dried '+herb).category,'Pantry')
    assert.equal(pantryHasIngredient('fresh '+herb,[herb]),false)
  }
  assert.equal(parseIngredientLine('roasted garlic cloves').identity,'roasted garlic')
  assert.equal(parseIngredientLine('ground cloves').identity,'cloves')
  assert.equal(ingredientClassification('green beans').category,'Produce')
  assert.equal(ingredientClassification('butter beans').category,'Pantry')
  assert.equal(ingredientClassification('egg noodles').category,'Pantry')
})

test('ordinary cooking water is preserved as source data but not a grocery requirement',()=>{
  const inputs=['1 cup warm water','2 cups water','water as needed','0.5 cup boiling water','1 cup room-temperature water','filtered water','water for steaming']
  const meals=plan(inputs),original=structuredClone(meals),list=buildShoppingList(meals)
  assert.equal(visible(list).length,0)
  assert.equal(all(list).length,inputs.length,'hidden metadata is retained rather than thrown away')
  for(const model of recipeIngredientModel(meals[0].meal)){
    assert.equal(model.kind,'ingredient');assert.equal(model.groceryRequired,false)
    assert.ok(inputs.includes(model.source.text))
  }
  assert.deepEqual(meals,original)
  assert.equal(getPantryRecipeMatch(meals[0].meal,[]).totalCount,0)
  assert.equal(visible(addMissingShoppingItems({},inputs,meals)).length,0)
})

test('water products and ambiguous descriptions remain purchasable or reviewable',()=>{
  for(const line of ['1 cup bottled water','1 cup coconut water','1 cup sparkling water','1 cup mineral water','1 cup rose water','1 cup orange blossom water','1 cup water chestnuts','water kefir','water spinach','water or broth']){
    const model=parseIngredientLine(line)
    assert.notEqual(model.groceryRequired,false,line)
    const list=buildShoppingList(plan([line]))
    assert.ok(all(list).some(item=>isShoppingItemVisible(item)||item.needsReview),line)
  }
})

test('water cache transitions preserve checked food, manual extras and removals without checking products',()=>{
  const meals=plan(['1 cup warm water','2 tbsp olive oil','2 cloves garlic','1 cup sparkling water'])
  const previous=buildShoppingList(meals),water=all(previous).find(i=>i.cookingInput)
  delete water.cookingInput // Shape of the prior preview cache.
  previous.Other.push({key:'manual-water',label:'Bottled water for guests',extra:true})
  const garlic=visible(previous).find(i=>i.label.includes('garlic'))
  let current=removeShoppingItem(previous,garlic)
  const checked=[water.key,visible(previous).find(i=>i.label.includes('olive oil')).key]
  for(let i=0;i<3;i++)current=rebuildShoppingList(JSON.parse(JSON.stringify(current)),meals,meals)
  assert.equal(visible(current).length,3)
  assert.ok(visible(current).some(i=>i.key==='manual-water'))
  assert.equal(isShoppingItemChecked(visible(current).find(i=>i.label.includes('sparkling')),checked),false)
  assert.equal(isShoppingItemChecked(visible(current).find(i=>i.label.includes('olive oil')),checked),true)
  current=restoreRemovedShoppingItems(current,meals)
  assert.equal(visible(current).length,4)
  current=rebuildShoppingList(current,meals,meals,['olive oil','garlic'])
  assert.equal(visible(current).length,2)
})

test('ambiguous and malformed source text is retained rather than cleaned into guessed groceries',()=>{
  for(const line of ['Kiebalsa','1 pint cherry tomatoes','1 cup dry red wine ((such as Cote du Rhone or Pinot Noir), 2 1/2 cups broth','2 tablespoons butter or olive oil','1 lemon, zested and juiced']){
    const model=parseIngredientLine(line)
    assert.equal(model.source.text,line)
    const list=all(buildShoppingList(plan([line])))
    assert.ok(list.length>0)
  }
})
