import { parseIngredientLine, recipeIngredientModel, ingredientMatchKey } from './ingredientModel.js'
export function normalizePantryName(value) {
  return typeof value === 'string' ? ingredientMatchKey(parseIngredientLine(value)) || '' : ''
}
export function pantryHasIngredient(ingredient, pantryNames = []) {
  const name=normalizePantryName(ingredient)
  return Boolean(name)&&pantryNames.some(item=>normalizePantryName(item)===name)
}

// Pantry cards use ingredient names for matching and formatted rows for display.
export function getPantryRecipeMatch(recipe, pantryNames = []) {
  const rows = recipeIngredientModel(recipe).filter(row => row.kind !== 'note' && row.groceryRequired !== false)
  const missingRows = rows.filter(row => row.kind !== 'ingredient' || !pantryHasIngredient(row.source.text, pantryNames))
  const totalCount = rows.length
  const matchedCount = totalCount - missingRows.length
  return {
    ...recipe,
    matchedCount,
    totalCount,
    matchPercentage: totalCount ? Math.round(matchedCount / totalCount * 100) : 0,
    missingIngredients: missingRows.map(row => row.source.text),
  }
}
