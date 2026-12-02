// Compatibility facade: all live identity parsing delegates to model v2.
import { parseIngredientLine, identityName } from './ingredientModel.js'
import { exactQuantity, quantityNumber, unitMeasure } from './ingredientUnits.js'
export { cleanText as cleanIngredientText } from './ingredientModel.js'
export const countNames=['lemon','lime','onion','egg','potato','tomato','carrot','avocado']
export const plurals={potato:'potatoes',tomato:'tomatoes'}
export function parseAmount(value) {const q=exactQuantity(value);return q?quantityNumber(q):null}
export function canonicalIngredient(value) {
  const model=parseIngredientLine(value)
  return model.kind==='ingredient'?identityName(model):String(value??'').trim().toLowerCase().replace(/\s+/g,' ')
}
export function parseIngredientText(value) {
  const model=parseIngredientLine(value)
  return {name:model.kind==='ingredient'?identityName(model):String(value??'').trim().toLowerCase().replace(/\s+/g,' '),amount:model.quantity.kind==='exact'?quantityNumber(model.quantity):null,unit:model.unit,kind:model.kind}
}
export function ingredientMeasure(name,unit) {return unitMeasure(unit|| (countNames.includes(name)?'whole':''))}
