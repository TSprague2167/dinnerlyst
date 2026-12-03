// Frozen b5c84df renderer. Cache recognition only.
import { formatIngredient, normalizeStructuredIngredients } from './ingredients.js'
import { canonicalIngredient, parseIngredientText, ingredientMeasure, parseAmount, countNames, plurals } from './ingredientLegacyV1.js'
const pantryHasIngredient = () => false
const quantityText = amount => String(Number(amount.toFixed(8)))
const shoppingCategory = () => 'Other'
export function buildPreviewV1ShoppingList(meals, pantryNames = [], excludedSources = new Set()) {
  const groups = new Map(), oldCounts = new Map()
  for (const { meal } of meals) {
    if (!meal) continue
    const rows = normalizeStructuredIngredients(meal.structured_ingredients)
    const entries = rows ? rows.map(row => ({ row, text: formatIngredient(row) })) :
      (Array.isArray(meal.ingredients) ? meal.ingredients : []).filter(text => typeof text === 'string').map(text => ({ text }))
    for (const { row, text } of entries) {
      if (!text.trim() || excludedSources.has(text) || pantryHasIngredient(row?.ingredient ?? text, pantryNames)) continue
      oldCounts.set(text, (oldCounts.get(text) || 0) + 1)
      const parsed = parseIngredientText(text)
      const explicitAmount = row ? parseAmount(row.amount) : null
      const amount = explicitAmount ?? parsed.amount
      let name = explicitAmount !== null ? canonicalIngredient(row.ingredient) : parsed.name
      const measure = ingredientMeasure(name, explicitAmount !== null ? row.unit : parsed.unit)
      if (measure.unit === 'cube' && name.includes('bouillon')) name = name.replace(/ cubes?$/, '')
      const structured = amount !== null
      const groupKey = JSON.stringify([structured ? 'structured' : 'opaque', name, structured ? measure.family : ''])
      if (!groups.has(groupKey)) {
        groups.set(groupKey, { name, structured, amount: 0, texts: new Set(), units: new Set(), measure, count: 0, label: row ? name : text })
      }
      const group = groups.get(groupKey)
      group.amount += (amount || 0) * measure.factor
      group.count++
      group.texts.add(text)
      group.units.add(measure.unit)
    }
  }
  const categories = { Produce: [], Meat: [], Dairy: [], Pantry: [], Other: [] }
  for (const group of groups.values()) {
    const { name, structured } = group
    // Keep existing single-unit labels/keys; only mixed compatible units use a base unit.
    const unit = group.units.size === 1 ? group.measure.unit : group.measure.base
    const amount = group.amount / (group.units.size === 1 ? group.measure.factor : 1)
    let label = `${group.label} (${group.count})`
    if (structured) {
      const quantity = quantityText(amount)
      if (unit === 'whole' && countNames.includes(name)) label = `${quantity} ${amount === 1 ? name : plurals[name] || name + 's'}`
      else if (unit === 'cube' || unit === 'clove') label = `${name} — ${quantity} ${unit}${amount === 1 ? '' : 's'}`
      else label = [quantity, unit, name].filter(Boolean).join(' ')
    }
    const key = structured ? `shopping:v1:${JSON.stringify([name, unit, quantityText(amount)])}` : label
    const legacyGroups = [...group.texts].map(text => [text, `${text} (${oldCounts.get(text)})`])
    const sourceCounts = [...group.texts].map(text => [text, oldCounts.get(text)])
    categories[shoppingCategory(name)].push({ key, label, legacyGroups, sourceCounts, generated: true })
  }
  return categories
}
