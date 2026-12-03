import { parseIngredientLine } from './ingredientModel.js'
// Read-only Shop presentation. Original items always reach persistence/handlers.
import { asShoppingItem, isShoppingItemVisible } from './shoppingList.js'

export function shoppingDisplayLabel(value) {
  const item = asShoppingItem(value)
  const source = item.legacyGroups?.length === 1 ? item.legacyGroups[0]?.[0] : null
  return item.generated === true && !item.extra && typeof source === 'string' &&
    item.key === item.label && item.label.toLowerCase() === `${source} (1)`.toLowerCase() &&
    item.legacyGroups[0].some(alias => typeof alias === 'string' && alias.toLowerCase() === item.label.toLowerCase())
    ? item.label.slice(0, -4) : item.label
}

export function shoppingDisplayCategory(item, originalCategory) {
  if(item?.ingredientModelVersion===2&&item.category)return item.category
  const model=parseIngredientLine(typeof item==='string'?item:item.legacyGroups?.[0]?.[0]||item.label)
  return model.category==='Other'?originalCategory:model.category
}

export function shoppingDisplayGroups(list) {
  const groups = new Map(['Produce', 'Meat', 'Dairy', 'Pantry', 'Other'].map(name => [name, []]))
  for (const [originalCategory, entries] of Object.entries(list)) {
    for (const item of entries) {
      if (!isShoppingItemVisible(item)) continue
      const category = shoppingDisplayCategory(item, originalCategory)
      if (!groups.has(category)) groups.set(category, [])
      groups.get(category).push(item)
    }
  }
  return [...groups].filter(([, items]) => items.length > 0)
}
