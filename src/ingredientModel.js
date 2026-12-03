import { exactQuantity, quantityTextInput, quantitySignature, canonicalUnit, leadingUnit } from './ingredientUnits.js'
import { ingredientClassification } from './ingredientCategories.js'
export const INGREDIENT_MODEL_VERSION=2
export const cleanText=value=>typeof value==='string'?value.replace(/\u00a0/g,' ').trim().replace(/\s+/g,' '):''
export const countNames=['lemon','lime','onion','egg','potato','tomato','carrot','avocado','cucumber','orange']
const plurals={potatoes:'potato',tomatoes:'tomato',thighs:'thigh',breasts:'breast',legs:'leg',wings:'wing',drumsticks:'drumstick',chops:'chop',hearts:'heart',dogs:'dog',buns:'bun',peppers:'pepper'}
export const isCountIngredient = name => countNames.includes(name.split(' ').at(-1)) || /(?:bell pepper|chile pepper|(?:chicken|turkey|duck) (?:thigh|breast|leg|wing|drumstick)|pork chop|lettuce heart|hot dog|hot dog bun)$/.test(name)
export const pluralIngredient = name => {const words=name.split(' '),last=words.pop();const irregular={potato:'potatoes',tomato:'tomatoes'};return [...words,irregular[last]||last+'s'].join(' ')}
const spellingAliases={kiebalsa:'kielbasa',keilbasa:'kielbasa',kielbassa:'kielbasa'}
const prepWords='diced|chopped|minced|sliced|cubed|shredded|grated|peeled|crushed|divided|undrained|drained|rinsed|trimmed|seeded|beaten|softened|melted|juiced|zested|halved|quartered|thawed|packed'
const notePattern=new RegExp(`^(?:(?:finely|roughly|thinly|freshly) )?(?:${prepWords})(?: (?:finely|roughly|thinly))?$|^(?:cut|chop|slice|dice|grate|shred) (?:into|in|to)\\b.*$|^(?:or )?(?:to taste|as needed)$|^for (?:garnish|serving|topping)$|^(?:bone-in|boneless|optional)$`,'i')
const prepAtom=`(?:(?:finely|roughly|thinly|freshly) )?(?:${prepWords})`
const compoundPreparation=new RegExp(`^${prepAtom}(?: and ${prepAtom})+$`,'i')
const toolPreparation=new RegExp(`^${prepAtom} (?:on|with|using) (?:a )?(?:microplane|box grater|grater|knife|mandoline)$`,'i')
const yieldPreparation=new RegExp(String.raw`^${prepAtom} \(about [0-9./ ]+ (?:cups?|tbsp|tsp)\)$`,'i')
const extraPreparation=/^(?:plus more (?:to taste|for (?:topping|serving|garnish))|more if needed for thinning|plus wedges for serving)$/i
export const definitePreparation=text=>{const t=cleanText(text);return notePattern.test(t)||compoundPreparation.test(t)||toolPreparation.test(t)||yieldPreparation.test(t)||extraPreparation.test(t)}
const textOf=value=>typeof value==='string'?value:JSON.stringify(value)??String(value)
function segments(text) {
  const parts=[];let start=0,depth=0,unbalanced=false
  for(let i=0;i<text.length;i++) {
    if(text[i]==='(')depth++
    else if(text[i]===')'){if(depth===0)unbalanced=true;else depth--}
    else if(text[i]===','&&depth===0){parts.push(text.slice(start,i));start=i+1}
  }
  parts.push(text.slice(start))
  return {parts,balanced:depth===0&&!unbalanced}
}
export function splitLegacyIngredients(text) {
  const {parts,balanced}=segments(text),result=[]
  for(const part of parts) {
    if(!part.trim())continue
    if(definitePreparation(part)&&result.length)result[result.length-1]+=', '+part.trim()
    else result.push(part.trim())
  }
  return {parts:result,balanced}
}
// Source precedence is explicit; a malformed structured row never discards its siblings.
export function ingredientSources(recipe) {
  const original=recipe.ingredientSource
  if(original!=null && (typeof original!=='object'||Array.isArray(original)||(!Object.hasOwn(original,'ingredients')&&!Object.hasOwn(original,'structured_ingredients'))))return [{index:'source',kind:'unknown',raw:original,text:textOf(original),invalid:true},...ingredientSources({...recipe,ingredientSource:null})]
  const source=original||recipe
  if(Array.isArray(source.structured_ingredients)&&source.structured_ingredients.length) {
    return source.structured_ingredients.map((row,index)=>{
      const valid=row&&typeof row==='object'&&!Array.isArray(row)
      const name=valid?(row.ingredient??row.item):null,amount=valid?(row.amount??row.quantity??''):''
      const unit=valid?(row.unit??''):''
      const conflict=valid&&((row.ingredient!=null&&row.item!=null&&row.ingredient!==row.item)||(row.amount!=null&&row.quantity!=null&&String(row.amount)!==String(row.quantity)))
      const supported=valid&&typeof name==='string'&&name.trim()&&['string','number'].includes(typeof amount)&&typeof unit==='string'&&!conflict
      return {index,kind:'structured',raw:row,text:supported?[String(amount),unit,name].filter(Boolean).join(' '):textOf(row),row:supported?{amount:String(amount),unit,ingredient:name}:null,invalid:!supported}
    })
  }
  if(source.structured_ingredients!=null&&!Array.isArray(source.structured_ingredients))return [{index:'structured',kind:'unknown',raw:source.structured_ingredients,text:textOf(source.structured_ingredients),invalid:true},...ingredientSources({ingredients:source.ingredients})]
  const raw=source.ingredients
  if(Array.isArray(raw))return raw.map((value,index)=>({index,kind:'array',raw:value,text:textOf(value),invalid:typeof value!=='string'||!value.trim()}))
  if(typeof raw==='string') {
    const {parts,balanced}=splitLegacyIngredients(raw)
    return parts.map((text,index)=>({index,kind:'text',raw:text,text,invalid:!balanced && (text.includes('(')||text.includes(')'))}))
  }
  return raw==null?[]:[{index:0,kind:'unknown',raw,text:textOf(raw),invalid:true}]
}
function foodIdentity(value) {
  let name=cleanText(value).toLowerCase().replace(/^(?:(?:boneless|skinless|bone-in|skin-on),?\s+)+/,m=>m.replace(/,/g,'')),preparation=[],notes=[],states=new Set(),parts=new Set(),form={state:'unknown',part:'whole',texture:'unknown'}
  const clauses=segments(name).parts
  name=clauses.shift().trim()
  for(const clause of clauses) {
    if(definitePreparation(clause))notes.push(clause.trim())
    else return {name:cleanText(value).toLowerCase(),form,preparation,notes,uncertain:true}
  }
  name=name.replace(/\s+(?:(?:or )?to taste|as needed|for garnish|for serving|optional)$/g,match=>{notes.push(match.trim());return ''})
  const prefix=new RegExp(`^(?:(?:finely|roughly|thinly|freshly) )?(${prepWords}) `)
  while(prefix.test(name))name=name.replace(prefix,(_m,action)=>{preparation.push(action);return ''})
  for(const note of notes) {const match=note.match(new RegExp(`\\b(${prepWords})\\b`));if(match)preparation.push(match[1]);else if(/^(?:cut|chop|slice|dice|grate|shred) /i.test(note))preparation.push(note)}
  name=name.replace(/^freshly (?=ground\b)/,'')
  // A form must be a standalone token: hyphenated compounds are food identity.
  name=name.replace(/(^|\s)(fresh|dried|frozen|canned|cooked|raw)(?=\s|$)/g,(_m,space,state)=>{states.add(state);form.state=state;return space})
  name=name.replace(/(^|\s)(powder|ground)(?=\s|$)/g,(_m,space,texture)=>{form.texture=texture;return space})
  name=name.replace(/(^|\s)(juice|zest)(?=\s|$)/g,(_m,space,part)=>{parts.add(part);form.part=part;return space})
  // Whole is a count modifier; medium/small/large remain size information in preparation.
  name=name.replace(/^(?:whole|medium|small|large) /,match=>{preparation.push(match.trim());return ''})
  name=cleanText(name).replace(/(\bgarlic) cloves?$/, '$1')
  const words=name.split(' '),last=words.at(-1)
  if(Object.hasOwn(plurals,last))words[words.length-1]=plurals[last]
  else if(countNames.includes(last?.slice(0,-1)))words[words.length-1]=last.slice(0,-1)
  name=words.map(word=>Object.hasOwn(spellingAliases,word)?spellingAliases[word]:word).join(' ')
  // Fresh is meaningful for herbs and produce, but count preparation does not imply a dry form.
  return {name,form,preparation:[...new Set(preparation)],notes,uncertain:!name||states.size>1||parts.size>1||(/\bor\b|\band\b/.test(name)&&!/^(?:kosher )?salt and (?:black )?pepper$/.test(name))}
}
export function identityName(model) {
  const {name,form}=model.identity?{name:model.identity,form:model.form}:model
  return [form.state!=='unknown'?form.state:'',form.texture==='ground'?'ground':'',name,form.texture==='powder'?'powder':'',form.part!=='whole'?form.part:''].filter(Boolean).join(' ')
}
export function parseIngredientLine(value,source={kind:'text',index:0}) {
  if(source.row && /^(?:to taste|as needed)$/i.test(cleanText(source.row.amount))) {
    const model=parseIngredientLine(source.row.ingredient+', '+source.row.amount,{...source,row:{...source.row,amount:''}})
    model.source={...source,text:typeof value==='string'?value:textOf(value)}
    return model
  }
  const raw=typeof value==='string'?value:textOf(value),text=quantityTextInput(cleanText(raw))
  const base={modelVersion:2,source:{...source,text:raw},quantity:{kind:'unspecified',raw:''},unit:'',package:null,identity:'',form:{state:'unknown',part:'whole',texture:'unknown'},preparation:[],notes:[],category:'Other',status:'parsed'}
  if(source.invalid || !text || !segments(text).balanced)return {...base,kind:'unresolved',status:'needs-review',reason:'The original ingredient could not be interpreted safely.'}
  if(definitePreparation(text))return {...base,kind:'note',notes:[raw]}
  const fruitJuice=text.match(/^juice of ((?:\d+\s+)?\d+\/\d+|\d+(?:\.\d+)?) (lemons?|limes?|oranges?)(, plus wedges for serving)?$/i)
  if(fruitJuice){const model=parseIngredientLine(`${fruitJuice[1]} whole ${fruitJuice[2]} juice`+(fruitJuice[3]||''),source);model.source={...source,text:raw};model.quantityBasis='source-fruit';return model}
  let rest=text,quantity=null,unit='',pack=null
  const prefix=rest.match(/^((?:\d+\s+)?\d+\/\d+|(?:\d+(?:\.\d+)?|\.\d+))(?:\s*([-–—]|to)\s*((?:\d+\s+)?\d+\/\d+|(?:\d+(?:\.\d+)?|\.\d+)))?\s+(.+)$/)
  if(prefix) {
    const first=exactQuantity(prefix[1])
    if(!first)return {...base,kind:'unresolved',status:'needs-review',reason:'The quantity is invalid.'}
    quantity=prefix[3]?{kind:'range',raw:`${prefix[1]}–${prefix[3]}`,min:first,max:exactQuantity(prefix[3])}:{kind:'exact',raw:prefix[1],...first}
    if(quantity.kind==='range'&&!quantity.max)return {...base,kind:'unresolved',status:'needs-review',reason:'The quantity range is invalid.'}
    rest=prefix[4]
    const packageMatch=rest.match(/^\(([^)]+)\)\s+(.+)$/)||rest.match(/^(\d+(?:\.\d+)?[- ](?:ounces?|oz|grams?|g))\s+(.+)$/i)
    if(packageMatch) {
      const content=packageMatch[1].replace(/(\d)-/,'$1 ').match(/^(\d+(?:\.\d+)?|\d+\/\d+)\s+(.+)$/)
      if(content&&exactQuantity(content[1])&&canonicalUnit(content[2]))pack={quantity:exactQuantity(content[1]),unit:canonicalUnit(content[2]),raw:packageMatch[1]}
      else return {...base,kind:'unresolved',status:'needs-review',reason:'The package size needs review.'}
      rest=packageMatch[2]
    }
    const leading=leadingUnit(rest)
    if(leading){unit=leading.unit;rest=leading.rest.replace(/^of /i,'')}
    else {const clauses=segments(rest).parts,head=clauses.shift();const suffix=head.match(/^(.*?)\s+(cubes?|cloves?|fillets?|sprigs?|stalks?|pieces?)$/i);if(suffix){unit=canonicalUnit(suffix[2]);rest=[suffix[1],...clauses].join(', ')}}
  }
  const food=foodIdentity(rest)
  if(!prefix && (/^[\d¼½¾⅓⅔]/.test(text)||/^(?:a|an|some|few|several)\s/i.test(text)))food.uncertain=true
  if(/^[{\[]|<[^>]+>/.test(rest)||/^(?:mix|stir|cook|serve|bake|fry|add|with|plus|or|for|about|approximately)\b/i.test(rest))food.uncertain=true
  if(unit==='can'&&food.form.state==='unknown')food.form.state='canned'
  const name=identityName(food)
  if(quantity && !unit) {
    if(isCountIngredient(food.name)&&!/^(?:imperial|uk|british)\b/.test(food.name))unit='whole'
    else if(source.kind!=='structured')return {...base,kind:'unresolved',status:'needs-review',reason:'The quantity has no recognized unit or count basis.'}
  }
  if(source.row?.unit && !canonicalUnit(source.row.unit))food.uncertain=true
  if(source.row && cleanText(source.row.amount) && !exactQuantity(source.row.amount) && !quantity)food.uncertain=true
  const model={...base,kind:food.uncertain?'unresolved':'ingredient',quantity:quantity||base.quantity,unit,package:pack,identity:food.name,form:food.form,preparation:food.preparation,notes:food.notes,status:food.uncertain?'needs-review':'parsed'}
  if(food.uncertain)model.reason='Keep this entry for review; its ingredient or alternatives are unclear.'
  const classification=ingredientClassification(food.name,food.form)
  model.category=classification.category
  model.groceryRequired=classification.groceryRequired
  model.classificationRule=classification.rule
  model.name=name
  return model
}
export function recipeIngredientModel(recipe) {
  const models=ingredientSources(recipe).flatMap(source=>{
    const parts=source.text.split(/,?\s+plus\s+(?=\d)/i)
    const expanded=parts.length>1&&segments(source.text).balanced&&parseIngredientLine(parts[0]).kind==='ingredient'&&parts.slice(1).every(part=>{const m=parseIngredientLine(part);return m.kind==='ingredient'&&m.quantity.kind==='exact'&&m.unit})
    return (expanded?parts:[source.text]).map((text,index)=>parseIngredientLine(text,{...source,...(expanded?{row:null,parentText:source.text,index:`${source.index}:${index}`}:{ }),recipeId:recipe.id??null}))
  })
  let previous=null
  for(const model of models) {
    if(model.kind==='note') {
      if(previous){model.parentIndex=previous.source.index;previous.notes.push(...model.notes)}
      else {model.status='needs-review';model.reason='Preparation note has no identifiable ingredient to attach to.'}
    } else if(model.kind==='ingredient')previous=model
    else previous=null
  }
  return models
}
export function ingredientMatchKey(model) {
  return model.kind==='ingredient'?identityName(model):null
}
export function measurementContext(model) {
  // Preparation affects volume density; package counts cannot lose their size.
  return JSON.stringify([model.package?[quantitySignature(model.package.quantity),model.package.unit]:null,
    (model.package||['cup','pint','tbsp','tsp','fl oz','ml','l'].includes(model.unit))?[...model.preparation].filter(x=>!['divided','whole','small','large','medium'].includes(x)).sort():[]])
}
