// Ordered grocery taxonomy. Rules describe food classes, never recipe IDs or
// quantities. Classification must not rewrite ingredient identity or qualifiers.
const vocabulary = words => new RegExp('\\b(?:' + words.split('|').join('|') + ')\\b', 'i')
const herbs = new Set('oregano basil parsley cilantro thyme rosemary sage mint dill chives tarragon marjoram chervil savory lemongrass'.split(' '))
export const isHerb = name => herbs.has(name)

// Exclude only definite ordinary cooking water. Product qualifiers deliberately
// fail this allowlist: bottled, mineral, sparkling, coconut, rose, orange blossom.
const cookingWater = /^(?:(?:warm|hot|cold|cool|lukewarm|boiling|boiled|tap|filtered|ice|room[- ]temperature)\s+)*water(?:\s+for\s+(?:cooking|boiling|steaming|poaching))?$/i
export const isCookingWater = name => cookingWater.test(name.trim())

export const GROCERY_TAXONOMY = [
  { id:'fresh-legumes-and-leafy-mustard', category:'Produce', pattern:/^(?:mustard greens|green beans|green peas|snow peas|snap peas|sugar snap peas|peas)$/i },
  { id:'preserved-produce', category:'Pantry', pattern:/\b(?:sun|freeze|air)-dried\b/i },
  { id:'prepared-chili', category:'Pantry', pattern:/^chili$/i },
  { id:'condiments-and-sweeteners', category:'Pantry', pattern:vocabulary('olives?|capers|pickles|aminos|honey|molasses|syrup|agave|mayonnaise|mustard|ketchup|relish|salsa|chutney|miso|tahini|hummus|pesto|jam|jelly|preserves|marmalade') },
  { id:'prepared-bases', category:'Pantry', pattern:vocabulary('broth|stock|bouillon|paste|sauce|dressing|marinade|gravy|soup|oil|vinegar|shortening|lard|ghee|cooking spray') },
  { id:'baking-and-grains', category:'Pantry', pattern:vocabulary('flour|sugar|starch|cornstarch|cornmeal|polenta|grits|oats|oatmeal|rice|quinoa|barley|bulgur|farro|couscous|millet|buckwheat|pasta|noodles|macaroni|spaghetti|linguine|fettuccine|penne|orzo|buns|bread|breadcrumbs|panko|crackers|chips|tortillas|wraps|yeast|baking soda|baking powder|cocoa|chocolate|vanilla|extract') },
  { id:'legumes-nuts-and-seeds', category:'Pantry', pattern:vocabulary('beans?|lentils|chickpeas|peas split|split peas|nuts?|flax|chia|almonds?|walnuts?|pecans?|cashews?|peanuts?|pistachios?|hazelnuts?|seeds|peanut butter|almond butter|coconut flakes|shredded coconut') },
  { id:'spices-and-seasonings', category:'Pantry', pattern:vocabulary('salt|black pepper|white pepper|cayenne(?: pepper)?|chili powder|chilli powder|paprika|cumin|cinnamon|nutmeg|turmeric|allspice|cardamom|cloves|coriander|fennel seed|saffron|sumac|anise|peppercorns?|red pepper flakes|crushed red pepper|dry rub|seasoning|spice|spices|curry|garam masala|five[- ]spice') },
  { id:'seafood-and-meat', category:'Meat', pattern:vocabulary('hot dogs?|brisket|kielbasa|beef|chicken|pork|turkey|sausage|bacon|salmon|fish|shrimp|prawns?|tuna|steak|lamb|veal|duck|ham|prosciutto|pepperoni|chorizo|cod|haddock|halibut|tilapia|trout|sardines?|anchov(?:y|ies)|crab|lobster|scallops?|mussels?|clams?|oysters?|squid|calamari') },
  { id:'dairy-eggs-and-alternatives', category:'Dairy', pattern:vocabulary('eggs?|cheese|parmesan|mozzarella|ricotta|cheddar|feta|gouda|provolone|pecorino|milk|cream|yogurt|yoghurt|butter|buttermilk|kefir|half[- ]and[- ]half') },
  { id:'vegetables-and-fruit', category:'Produce', pattern:vocabulary('garlic|ginger|galangal|lettuce|tomato(?:es)?|onions?|shallots?|scallions?|leeks?|peppers?|potato(?:es)?|carrots?|spinach|avocados?|lemons?|limes?|broccoli|zucchini|courgettes?|mushrooms?|cucumbers?|brussels sprouts|cabbage|kale|chard|arugula|rocket|celery|asparagus|cauliflower|eggplant|aubergine|squash|pumpkin|beets?|radishes?|turnips?|parsnips?|artichokes?|fennel|bok choy|green beans|green peas|snow peas|snap peas|corn|okra|apples?|oranges?|bananas?|berries|strawberries|blueberries|raspberries|blackberries|grapes?|peaches?|pears?|plums?|apricots?|pineapple|mango(?:es)?|melon|watermelon|kiwi|cherries|dates?|figs?|pomegranate') },
  { id:'beverages-and-water-products', category:'Pantry', pattern:vocabulary('water|coffee|tea|wine|beer|cider|sake|vermouth|rum|bourbon|brandy|vodka|sherry') },
  { id:'kitchen-consumables', category:'Pantry', pattern:vocabulary('parchment|foil|toothpicks|skewers|kitchen twine|cheesecloth') },
]

export function ingredientClassification(name, form={}) {
  const result = (category, rule, groceryRequired=true) => ({ category, rule, groceryRequired })
  if(isCookingWater(name))return result('Other','ordinary-cooking-water',false)
  // Herbs without an explicit form stay unknown; powder and dried forms are
  // shelf-stable. Unknown-form herbs use the Produce aisle without assigning
  // a fresh/dried form or changing matching identities.
  if(isHerb(name))return result(form.state==='dried'||(form.state!=='fresh'&&['powder','ground'].includes(form.texture))?'Pantry':'Produce','herb-form')
  if(form.texture==='ground' && /^(?:ginger|turmeric|coriander|fennel|anise)$/.test(name))return result('Pantry','ground-spice')
  if(form.texture==='powder')return result('Pantry','powdered-ingredient')
  if(form.state==='canned'||form.state==='dried')return result('Pantry','preserved-form')
  const rule=GROCERY_TAXONOMY.find(rule=>rule.pattern.test(name))
  return rule?result(rule.category,rule.id):result('Other','unclassified')
}
export const ingredientCategory = (name,form={}) => ingredientClassification(name,form).category
