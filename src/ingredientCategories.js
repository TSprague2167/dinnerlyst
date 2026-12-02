// Food-class vocabulary, independent of recipes, labels and checkbox identities.
// Specific compound food classes take precedence over their individual words.
const herbs=new Set('oregano basil parsley cilantro thyme rosemary sage mint dill chives tarragon marjoram'.split(' '))
export const isHerb = name => herbs.has(name)
export function ingredientCategory(name,form={}) {
  if(/\b(?:[a-z]+)?starch\b/.test(name))return 'Pantry'
  // Shelf-stable preservation and condiment/grain classes precede fresh produce.
  if(/\b(?:sun|freeze|air)-dried\b/.test(name))return 'Pantry'
  if(/\b(?:oats|oatmeal|mayonnaise|mustard)\b/.test(name) && !/\bmustard greens\b/.test(name))return 'Pantry'
  if(form.texture==='powder')return 'Pantry'
  if (/\b(broth|stock|bouillon|paste|sauce|flour|sugar|oil|vinegar|powder|beans?|lentils|rice|pasta|noodles|bread|tortillas|seasoning|seeds|dressing)\b/.test(name))return 'Pantry'
  if (/\bblack pepper\b/.test(name)||/\bsalt\b/.test(name)||/^(paprika|cumin|cinnamon|nutmeg|turmeric)$/.test(name))return 'Pantry'
  if(isHerb(name))return form.state==='dried'?'Pantry':form.state==='fresh'?'Produce':'Other'
  if(/\b(beef|chicken|pork|turkey|sausage|bacon|salmon|fish|shrimp|tuna|steak)\b/.test(name))return 'Meat'
  if(/\b(eggs?|cheese|parmesan|mozzarella|ricotta|milk|cream|yogurt|butter)\b/.test(name))return 'Dairy'
  if(form.state==='dried')return 'Pantry'
  if(form.state==='canned')return 'Pantry'
  if(/\b(cucumbers?|mustard greens|garlic|lettuce|tomatoes?|onions?|bell pepper|potatoes?|carrots?|spinach|avocados?|lemons?|limes?|broccoli|zucchini|mushrooms?)\b/.test(name))return 'Produce'
  return 'Other'
}
