import { pantryHasIngredient } from './pantry.js'
import { recipeIngredientModel, parseIngredientLine, measurementContext, isCountIngredient, pluralIngredient } from './ingredientModel.js'
import { rational, exactQuantity, addQuantity, multiplyQuantity, quantityNumber, quantitySignature, formatQuantity, toBaseQuantity, fromBaseQuantity, unitLabel } from './ingredientUnits.js'
import { ingredientCategory } from './ingredientCategories.js'

import { canonicalIngredient, parseIngredientText, ingredientMeasure } from './ingredientIdentity.js'
import { buildPreviewV1ShoppingList } from './shoppingPreviewV1.js'
import { buildPreviousShoppingList } from './shoppingLegacy.js'
export { parseAmount } from './ingredientIdentity.js'
const quantityText = amount => String(Number(amount.toFixed(8)))
export function shoppingCategory(name) {
  const model=parseIngredientLine(name)
  return ingredientCategory(model.identity,model.form)
}
export function asShoppingItem(item) {
  return typeof item === 'string' ? { key: item, label: item, legacyGroups: [[item]] } : item
}
export function isShoppingItemChecked(item, checked) {
  const entry = asShoppingItem(item)
  return checked.includes(entry.key) || (entry.legacyGroups?.length > 0 &&
    entry.legacyGroups.every(group => group.some(alias => checked.includes(alias))))
}
export function shoppingCheckIdentities(item) {
  const entry = asShoppingItem(item)
  return [...new Set([entry.key, ...(entry.legacyGroups || []).flat()])]
}
// Removal identities are separate from quantity-sensitive checked-item keys.
export function shoppingRemovalKey(value) {
  const item = asShoppingItem(value)
  if(item.comparison) return JSON.stringify(['structured',item.comparison.identity,item.comparison.family,item.comparison.context])
  if (item.extra || !item.generated) return JSON.stringify(['extra', item.key])
  if (item.key.startsWith('shopping:v1:')) {
    try {
      const parts = JSON.parse(item.key.slice('shopping:v1:'.length))
      if (Array.isArray(parts) && parts.length === 3 && parts.every(part => typeof part === 'string')) {
        const name = canonicalIngredient(parts[0])
        const parsed=parseIngredientLine(parts[0]); const measure=ingredientMeasure(name,parts[1])
        return JSON.stringify(['structured', name, measure.family, measurementContext({...parsed,unit:measure.unit})])
      }
    } catch { /* A legacy key remains exact rather than guessed. */ }
  }
  return JSON.stringify(['legacy', item.legacyGroups?.[0]?.[0] ?? item.key])
}
export function isShoppingItemVisible(value) {
  const item = asShoppingItem(value)
  return !item.pantryHidden && !item.userRemoved && !item.note && !item.needsReview && !item.cookingInput
}
function mapShoppingItems(list, transform) {
  return Object.fromEntries(Object.entries(list).map(([category, entries]) => [category, entries.map(item => transform(asShoppingItem(item)))]))
}
export function removeShoppingItem(list, value) {
  const identity = shoppingRemovalKey(value)
  return mapShoppingItems(list, item => shoppingRemovalKey(item) === identity ? { ...item, userRemoved: true } : item)
}
function clearShoppingRemoval(item) {
  const restored = { ...item }
  delete restored.userRemoved
  return restored
}
export function restoreRemovedShoppingItems(list, meals, pantryNames = []) {
  return rebuildShoppingList(mapShoppingItems(list, clearShoppingRemoval), meals, meals, pantryNames)
}
function itemHasSource(item, source) {
  return item.label === source || (item.generated && item.legacyGroups?.some(group => group[0] === source))
}
export function shoppingContainsIngredient(list, source) {
  return Object.values(list).flat().some(value => (isShoppingItemVisible(value) || (asShoppingItem(value).needsReview&&!asShoppingItem(value).userRemoved)) && itemHasSource(asShoppingItem(value), source))
}
export function addMissingShoppingItems(list, missingIngredients, meals, pantryNames = []) {
  const removed = new Set(Object.values(list).flat().map(asShoppingItem)
    .filter(item => item.userRemoved && missingIngredients.some(source => itemHasSource(item, source)))
    .map(shoppingRemovalKey))
  const restored = removed.size ? rebuildShoppingList(mapShoppingItems(list, item =>
    removed.has(shoppingRemovalKey(item)) ? clearShoppingRemoval(item) : item), meals, meals, pantryNames) : list
  const result = { ...restored, Other: [...(restored.Other || [])] }
  for (const source of missingIngredients) {
    if (!shoppingContainsIngredient(result, source)) {
      const model=parseIngredientLine(source)
      if(model.kind==='note'||model.groceryRequired===false)continue
      result.Other.push({ ...asShoppingItem(source), extra: true, ...(model.kind==='unresolved'?{needsReview:true,reviewReason:model.reason}:{} ) })
    }
  }
  return result
}

export function buildShoppingList(meals, pantryNames = [], excludedSources = new Set()) {
  const groups=new Map(),counts=new Map(),auxiliary=[]
  for(const {meal} of meals) {
    if(!meal)continue
    const models=recipeIngredientModel(meal)
    if(!models.length)auxiliary.push({key:`ingredient-missing:v2:${meal.id??meal.name??''}`,label:'No ingredient list saved.',generated:true,ingredientModelVersion:2,needsReview:true,sourceRecipe:meal.name||'Recipe',reviewReason:'This recipe has no ingredient list; check the original recipe before shopping.',legacyGroups:[]})
    for(const model of models) {
      const text=model.source.text
      if(model.kind!=='ingredient') {
        auxiliary.push({key:`ingredient:v2:${JSON.stringify([meal.id??'',model.source.index,text])}`,label:text,generated:true,ingredientModelVersion:2,
          note:model.kind==='note',needsReview:model.status==='needs-review',reviewReason:model.reason,sourceRecipe:meal.name||'Recipe',legacyGroups:[[text,`${text} (1)`]]})
        continue
      }
      if(excludedSources.has(text)||pantryHasIngredient(text,pantryNames))continue
      counts.set(text,(counts.get(text)||0)+1)
      const exact=model.quantity.kind==='exact'
      const measure=ingredientMeasure(model.name,model.unit)
      const context=measurementContext({...model,unit:measure.unit})
      const key=JSON.stringify([exact?'exact':model.quantity.kind,model.name,measure.family,context,model.quantity.kind==='range'?'range':exact?'':model.quantity.raw])
      if(!groups.has(key))groups.set(key,{model,measure,context,amount:rational(0),minAmount:rational(0),maxAmount:rational(0),texts:new Set(),models:[],units:new Set(),count:0})
      const group=groups.get(key)
      if(exact)group.amount=addQuantity(group.amount,toBaseQuantity(model.quantity,measure))
      if(model.quantity.kind==='range'){group.minAmount=addQuantity(group.minAmount,toBaseQuantity(model.quantity.min,measure));group.maxAmount=addQuantity(group.maxAmount,toBaseQuantity(model.quantity.max,measure))}
      group.texts.add(text);group.units.add(measure.unit);group.models.push(model);group.count++
    }
  }
  const categories={Produce:[],Meat:[],Dairy:[],Pantry:[],Other:[]}
  for(const group of groups.values()) {
    const {model,measure,context}=group,exact=model.quantity.kind==='exact'
    const mixedMassSystems=measure.family==='mass' && [...group.units].some(unit=>['g','kg'].includes(unit)) && [...group.units].some(unit=>['lb','oz'].includes(unit))
    const unit=group.units.size===1?measure.unit:mixedMassSystems?'g':measure.base
    const amount=fromBaseQuantity(group.amount,unit)
    const prep=[...new Set(model.preparation)].filter(x=>!['divided','whole','small','medium','large','undrained','drained','rinsed'].includes(x))
    const displayName=[...(['whole','clove','cube'].includes(unit)?[]:prep.filter(action=>!action.includes(' '))),model.name].join(' ')
    let label=`${model.name} (${group.count})`
    if(exact) {
      const quantity=formatQuantity(amount),number=quantityNumber(amount)
      if(model.quantityBasis==='source-fruit')label=`${quantity} ${number===1?model.identity:pluralIngredient(model.identity)} for juice`
      else if(model.package)label=unit==='whole'?`${quantity} (${model.package.raw}) ${number===1?displayName:pluralIngredient(displayName)}`:`${quantity} ${unit}${number===1?'':'s'} (${model.package.raw}) ${displayName}`
      else if(unit==='whole'&&isCountIngredient(model.identity))label=`${quantity} ${number===1?displayName:pluralIngredient(displayName)}`
      else if(unit==='cube'||unit==='clove')label=`${displayName} — ${quantity} ${unit}${number===1?'':'s'}`
      else label=[quantity,unitLabel(unit,amount),displayName].filter(Boolean).join(' ')
    } else if(model.quantity.kind==='range') {
      const rangeText=`${formatQuantity(fromBaseQuantity(group.minAmount,unit))}–${formatQuantity(fromBaseQuantity(group.maxAmount,unit))}`
      label=unit==='whole'&&isCountIngredient(model.identity)?`${rangeText} ${pluralIngredient(displayName)}`:`${rangeText} ${unitLabel(unit,fromBaseQuantity(group.maxAmount,unit))} ${displayName}`.replace(/\s+/g,' ')
    }
    else if(model.notes.length||prep.length)label=`${displayName}${model.notes.length?' — '+model.notes.join('; '):''}`
    const extraNotes=[...new Set(group.models.flatMap(m=>m.notes))].filter(note=>/^(?:plus more|more if needed|plus wedges)/i.test(note))
    if(exact&&extraNotes.length)label+=' — '+extraNotes.join('; ')
    const numeric=exact?quantityText(quantityNumber(amount)):null
    const numericQuantity=exact?exactQuantity(numeric):null
    const simple=exact && numericQuantity && context==='[null,[]]' && quantitySignature(numericQuantity)===quantitySignature(amount)
    const rangeSignature=model.quantity.kind==='range'?`range:${quantitySignature(group.minAmount)}:${quantitySignature(group.maxAmount)}`:null
    const key=exact?(simple?`shopping:v1:${JSON.stringify([model.name,unit,numeric])}`:`shopping:v2:${JSON.stringify([model.name,unit,quantitySignature(amount),context])}`):
      model.notes.length||prep.length||model.quantity.kind==='range'?`shopping:v2:${JSON.stringify([model.name,unit,rangeSignature||model.quantity.raw||'unspecified',context,group.count])}`:label
    const legacyGroups=[...group.texts].map(text=>[text,`${text} (${counts.get(text)})`])
    const sourceCounts=[...group.texts].map(text=>[text,counts.get(text)])
    const comparison={identity:model.name,family:measure.family,context,quantityKind:model.quantity.kind,baseQuantity:exact?quantitySignature(group.amount):null}
    categories[model.category].push({key,label,legacyGroups,sourceCounts,generated:true,ingredientModelVersion:2,comparison,category:model.category,...(model.groceryRequired===false?{cookingInput:true}:{})})
  }
  categories.Other.push(...auxiliary)
  return categories
}

function sourceCounts(item) {
  if (Array.isArray(item.sourceCounts)) return new Map(item.sourceCounts)
  const counts = new Map()
  for (const group of item.legacyGroups || []) {
    const text = group[0]
    const suffix = group.find(alias => typeof alias === 'string' && alias.startsWith(text + ' (') && /^ \(\d+\)$/.test(alias.slice(text.length)))
    if (!suffix) return null
    counts.set(text, Number(suffix.slice(text.length + 2, -1)))
  }
  return counts.size ? counts : null
}
function physicalKey(item) {
  if(item.comparison) return item.comparison.quantityKind==='exact'?JSON.stringify([item.comparison.identity,item.comparison.family,item.comparison.context,item.comparison.baseQuantity]):null
  if (!item.key.startsWith('shopping:v1:')) return null
  try {
    const [rawName, unit, amount] = JSON.parse(item.key.slice('shopping:v1:'.length))
    const parsed=parseIngredientLine(rawName),name=canonicalIngredient(rawName),measure=ingredientMeasure(name,unit),value=exactQuantity(amount)
    return !value?null:JSON.stringify([name,measure.family,measurementContext({...parsed,unit:measure.unit}),quantitySignature(toBaseQuantity(value,measure))])
  } catch { return null }
}
function preserveChecks(items, priorItems) {
  for (const item of items) {
    for (const prior of priorItems) {
      if (!prior.generated || prior.extra || item.note || item.needsReview || prior.note || prior.needsReview) continue
      if ((prior.legacyGroups||[]).every(group=>parseIngredientLine(group[0]).kind==='note')) continue
      const oldCounts = sourceCounts(prior), counts = sourceCounts(item)
      const samePhysical = physicalKey(prior) !== null && physicalKey(prior) === physicalKey(item)
      const oldForms=new Set((prior.legacyGroups||[]).map(group=>parseIngredientLine(group[0])).filter(m=>m.kind==='ingredient').map(m=>m.name))
      const covered = oldForms.size<=1 && oldCounts && counts && [...oldCounts].every(([text, count]) => counts.get(text) === count)
      // Preserve the existing opaque-to-structured compatibility rule, but only
      // for unquantified names with exactly one possible new measured item.
      const rawNames = (prior.legacyGroups || []).map(group => group[0])
      const candidates = !prior.key.startsWith('shopping:v1:') && rawNames.length &&
        rawNames.every(text => parseIngredientText(text).amount === null) &&
        !items.some(entry => !entry.key.startsWith('shopping:v1:') &&
          entry.legacyGroups.some(group => rawNames.includes(group[0]))) ? items.filter(entry =>
          entry.key.startsWith('shopping:v1:') && rawNames.every(text =>
            canonicalIngredient(text) === JSON.parse(entry.key.slice('shopping:v1:'.length))[0])) : []
      const migrated = candidates.length === 1 && candidates[0] === item
      for (const group of item.legacyGroups) {
        // Keep AND semantics between source groups: checking one former item
        // must not check a newly merged item that still has unchecked sources.
        if (samePhysical || migrated || (covered && oldCounts.has(group[0]))) group.push(prior.key)
        if (covered) {
          const previous = prior.legacyGroups?.find(old => old[0] === group[0])
          if (previous) group.push(...previous)
        }
        group.splice(0, group.length, ...new Set(group))
      }
    }
  }
}

export function refreshWeeklyMeals(meals, recipes) {
  const byId = new Map(recipes.map(recipe => [String(recipe.id), recipe]))
  return meals.map(item => {
    const current = item.meal && byId.get(String(item.meal.id))
    return item.meal ? { ...item, meal: current || null } : item
  })
}

export function rebuildShoppingList(previous, oldMeals, refreshedMeals, pantryNames = []) {
  const priorItems = Object.values(previous || {}).flat().map(asShoppingItem)
  const oldGenerated = [
    ...Object.values(buildShoppingList(oldMeals)).flat(),
    ...Object.values(buildPreviousShoppingList(oldMeals)).flat(),
    ...Object.values(buildPreviewV1ShoppingList(oldMeals)).flat(),
  ]
  const provenance = priorItems.map(item => {
    if(item.generated||item.extra)return item
    const matched=oldGenerated.find(old=>old.label===item.label)
    return matched?{...matched,...item,generated:true,legacyGroups:matched.legacyGroups}:item
  })
  const removed = new Set(provenance.filter(item => item.userRemoved).map(shoppingRemovalKey))
  const applyRemovals = list => mapShoppingItems(list, item =>
    removed.has(shoppingRemovalKey(item)) ? { ...item, userRemoved: true } : item)
  const generated = buildShoppingList(refreshedMeals)
  // An older removed item can now join a normalized total. Exclude only its
  // original sources, preserving the other former item's visible contribution.
  const excludedSources = new Set()
  for (const prior of provenance) {
    // Parser corrections can change an identity without changing its source.
    // Preserve removal of those exact source rows, never a guessed food alias.
    if (prior.userRemoved && prior.generated && prior.comparison) {
      const sources = new Set((prior.legacyGroups || []).map(group => group[0]))
      for (const item of Object.values(generated).flat()) {
        if (shoppingRemovalKey(item) === shoppingRemovalKey(prior)) continue
        for (const group of item.legacyGroups || []) {
          if (sources.has(group[0])) excludedSources.add(group[0])
        }
      }
    }
    if (!prior.userRemoved || !prior.generated || prior.comparison || prior.key.startsWith('shopping:v1:')) continue
    if((prior.legacyGroups||[]).every(group=>parseIngredientLine(group[0]).kind==='note'))continue
    const sources = new Set((prior.legacyGroups || []).map(group => group[0]))
    for (const item of Object.values(generated).flat()) {
      const matching = item.legacyGroups.filter(group => sources.has(group[0]))
      if (matching.length && (item.comparison?.quantityKind==='exact' || item.key.startsWith('shopping:v1:') ||
          shoppingRemovalKey(item) !== shoppingRemovalKey(prior) ||
          item.legacyGroups.some(group => !sources.has(group[0])))) {
        for (const group of matching) excludedSources.add(group[0])
      }
    }
  }
  const oldLabels = new Set(oldGenerated.map(item => item.label))
  const result = excludedSources.size ? buildShoppingList(refreshedMeals, [], excludedSources) : generated
  for(const prior of provenance) {
    if(!prior.generated||prior.extra||prior.ingredientModelVersion===2)continue
    const forms=new Set((prior.legacyGroups||[]).map(group=>parseIngredientLine(group[0])).filter(model=>model.kind==='ingredient').map(model=>model.name))
    if(forms.size>1)result.Other.push({key:`ingredient-review:v2:${prior.key}`,label:prior.label,extra:true,needsReview:true,ingredientModelVersion:2,
      legacyGroups:[[prior.key]],reviewReason:"This older combined entry contained different ingredient forms. Its previous check was retained here; review the separated groceries before checking them.",originalEntry:prior})
  }
  const newItems = Object.values(result).flat()
  preserveChecks(newItems, provenance)
  for (const [category, entries] of Object.entries(previous || {})) {
    if (!Array.isArray(entries)) continue
    for (const value of entries) {
      const item = asShoppingItem(value)
      // Old lists have no provenance. Only remove exact reconstructed generated
      // labels; retain all unknown items to avoid losing manually added groceries.
      if (item.userRemoved) {
        // Keep a marker even when no current recipe needs this ingredient.
        // A changed aggregate quantity can reuse the marker's removal identity.
        const represented = Object.values(result).flat().some(entry => shoppingRemovalKey(entry) === shoppingRemovalKey(item))
        if (!represented) {
          if (!result[category]) result[category] = []
          result[category].push(item)
        }
      } else if (item.extra || (!item.generated && !oldLabels.has(item.label))) {
        if (!result[category]) result[category] = []
        if (!result[category].some(entry => entry.key === item.key)) result[category].push(item)
      }
    }
  }
  if (!pantryNames.length) return applyRemovals(result)
  const visible = buildShoppingList(refreshedMeals, pantryNames, excludedSources)
  const visibleByKey = new Map(Object.values(visible).flat().map(item => [item.key, item]))
  for (const [category, entries] of Object.entries(result)) {
    visible[category] ||= []
    for (const item of entries) {
      if (!item.generated || item.extra) {
        visible[category].push(item)
      } else if (visibleByKey.has(item.key)) {
        visibleByKey.get(item.key).legacyGroups = item.legacyGroups
      } else {
        // Retain only invisible checkbox metadata so pantry removal/refresh can
        // restore compatibility aliases without touching persisted checked rows.
        visible[category].push({ ...item, pantryHidden: true })
      }
    }
  }
  return applyRemovals(visible)
}
