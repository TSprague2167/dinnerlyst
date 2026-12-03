// Offline bridge for real-local database tests. No network or credentials.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {getIngredientRows,formatIngredient,validateIngredientRows,ingredientReviewWarning} from '../../src/ingredients.js'
import {buildShoppingList,isShoppingItemVisible,isShoppingItemChecked} from '../../src/shoppingList.js'
import {getPantryRecipeMatch} from '../../src/pantry.js'
const fixtures=JSON.parse(readFileSync(new URL('../fixtures/importer-ingredient-payloads.json',import.meta.url)))
if(process.argv[2]==='payloads'){
  console.log(JSON.stringify(fixtures.map(f=>{
    const {rows,error}=validateIngredientRows(getIngredientRows({ingredients:f.payload.ingredients}))
    assert.equal(error,null)
    return {case:f.case,pantry:f.pantry,payload:{name:f.payload.name,ingredients:rows.map(formatIngredient).join(', '),structured_ingredients:rows,instructions:f.payload.instructions.join('\n\n'),image_url:f.payload.image,categories:[],diet_tags:[]}}
  })))
}else{
  const saved=JSON.parse(readFileSync(0,'utf8'))
  console.log(JSON.stringify(saved.map(record=>{
    const fixture=fixtures.find(f=>f.case===record.case),raw=record.recipe
    const rows=getIngredientRows(raw),meal={...raw,ingredientSource:{ingredients:raw.ingredients,structured_ingredients:raw.structured_ingredients},structured_ingredients:rows,ingredients:rows.map(formatIngredient)}
    const list=buildShoppingList([{day:'Monday',meal}],record.pantry)
    const all=Object.values(list).flat(),visible=all.filter(isShoppingItemVisible)
    assert.equal(visible.length,fixture.visible,fixture.case)
    assert.equal(all.filter(i=>i.needsReview).length,fixture.review,fixture.case)
    assert.equal(Boolean(ingredientReviewWarning(meal)),fixture.review>0)
    assert.equal(meal.instructions,fixture.payload.instructions.join('\n\n'))
    const match=getPantryRecipeMatch(meal,record.pantry)
    if(fixture.pantry.length)assert.ok(match.matchedCount>0)
    if(record.checked)assert.ok(visible.some(i=>isShoppingItemChecked(i,record.checked)))
    return {case:fixture.case,visible:visible.length,review:fixture.review,status:'PASS',checkKey:visible[0]?.key}
  })))
}
