// Exact, JSON-safe rationals; no floating-point arithmetic in ingredient totals.
const gcd = (a,b) => b ? gcd(b,a%b) : a
export function rational(n,d=1n) {
  n=BigInt(n); d=BigInt(d)
  if (d<=0n || n<0n) return null
  const divisor=gcd(n,d)
  return {numerator:String(n/divisor),denominator:String(d/divisor)}
}
export const addQuantity = (a,b) => rational(BigInt(a.numerator)*BigInt(b.denominator)+BigInt(b.numerator)*BigInt(a.denominator),BigInt(a.denominator)*BigInt(b.denominator))
export const multiplyQuantity = (a,n,d=1) => rational(BigInt(a.numerator)*BigInt(n),BigInt(a.denominator)*BigInt(d))
export const quantityNumber = q => Number(q.numerator)/Number(q.denominator)
export const quantitySignature = q => `${q.numerator}/${q.denominator}`
const fractions={'¼':'1/4','½':'1/2','¾':'3/4','⅐':'1/7','⅑':'1/9','⅒':'1/10','⅓':'1/3','⅔':'2/3','⅕':'1/5','⅖':'2/5','⅗':'3/5','⅘':'4/5','⅙':'1/6','⅚':'5/6','⅛':'1/8','⅜':'3/8','⅝':'5/8','⅞':'7/8'}
export function quantityTextInput(value) {
  return String(value??'').replace(/&frac(\d)(\d);/g,'$1/$2').replace(/\u2044/g,'/')
    .replace(/(\d)([¼½¾⅐⅑⅒⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])/g,'$1 $2')
    .replace(/[¼½¾⅐⅑⅒⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]/g,c=>fractions[c]).replace(/\s+/g,' ').trim()
}
export function exactQuantity(value) {
  const text=quantityTextInput(value)
  if(text.length>128)return null
  let match=text.match(/^(?:(\d+) )?(\d+)\/(\d+)$/)
  if(match) {const d=BigInt(match[3]);return d ? rational(BigInt(match[1]||0)*d+BigInt(match[2]),d):null}
  match=text.match(/^(\d*)(?:\.(\d+))?$/)
  if(!match || (!match[1]&&!match[2]))return null
  const decimal=match[2]||''
  return rational(BigInt((match[1]||'0')+decimal),10n**BigInt(decimal.length))
}
export function formatQuantity(q) {
  const n=BigInt(q.numerator),d=BigInt(q.denominator)
  if(d===1n)return String(n)
  if(d<=16n) return n>d ? `${n/d} ${n%d}/${d}` : `${n}/${d}`
  // Preserve unusually precise source values exactly rather than snapping to a fraction.
  const value=quantityNumber(q)
  if(Number.isFinite(value)&&Math.abs(value)<1000000) {
    for(const denominator of [2,3,4,6,8,12,16]) {
      const numerator=Math.round(value*denominator)
      if(Math.abs(value-numerator/denominator)<=0.000001)return `≈ ${formatQuantity(rational(numerator,denominator))}`
    }
  }
  return Number.isFinite(value) ? `≈ ${Number(value.toPrecision(5))}` : `${n}/${d}`
}
const aliases={
  pound:'lb',pounds:'lb',lbs:'lb',lb:'lb',ounce:'oz',ounces:'oz',oz:'oz',
  cup:'cup',cups:'cup',c:'cup',tablespoon:'tbsp',tablespoons:'tbsp',tbsp:'tbsp',tbs:'tbsp',
  teaspoon:'tsp',teaspoons:'tsp',tsp:'tsp',clove:'clove',cloves:'clove',cube:'cube',cubes:'cube',whole:'whole',
  gram:'g',grams:'g',g:'g',kilogram:'kg',kilograms:'kg',kg:'kg',milliliter:'ml',milliliters:'ml',ml:'ml',liter:'l',liters:'l',l:'l',
  pint:'pint',pints:'pint',pt:'pint','us pint':'pint','us pints':'pint',
  'fl oz':'fl oz','fluid ounce':'fl oz','fluid ounces':'fl oz',can:'can',cans:'can',package:'package',packages:'package',pkg:'package',
  sprig:'sprig',sprigs:'sprig',bunch:'bunch',bunches:'bunch',slice:'slice',slices:'slice',piece:'piece',pieces:'piece',
  head:'head',heads:'head',stalk:'stalk',stalks:'stalk',fillet:'fillet',fillets:'fillet',pinch:'pinch',pinches:'pinch',
}
export function canonicalUnit(raw) {
  const text=String(raw??'').trim().replace(/\./g,'').replace(/\s+/g,' ')
  if(text==='T')return 'tbsp'
  if(text==='t')return 'tsp'
  return Object.hasOwn(aliases,text.toLowerCase())?aliases[text.toLowerCase()]:null
}
export function leadingUnit(text) {
  const words=text.split(' ')
  for(let length=Math.min(3,words.length);length>0;length--) {
    const unit=canonicalUnit(words.slice(0,length).join(' '))
    if(unit)return {unit,rest:words.slice(length).join(' ')}
  }
  return null
}
const measures={tsp:['us-volume',1,'tsp'],tbsp:['us-volume',3,'tsp'],cup:['us-volume',48,'tsp'],pint:['us-volume',96,'tsp'],'fl oz':['us-volume',6,'tsp'],oz:['us-mass',1,'oz'],lb:['us-mass',16,'oz'],g:['metric-mass',1,'g'],kg:['metric-mass',1000,'g'],ml:['metric-volume',1,'ml'],l:['metric-volume',1000,'ml']}
export function unitMeasure(raw) {
  const unit=canonicalUnit(raw)||String(raw??'').trim().toLowerCase()
  const [family,factor,base]=Object.hasOwn(measures,unit)?measures[unit]:['unit:'+unit,1,unit]
  if(['oz','lb','g','kg'].includes(unit)) {
    const [n,d]=({oz:[28349523125n,1000000000n],lb:[45359237n,100000n],g:[1n,1n],kg:[1000n,1n]})[unit]
    return {unit,family:'mass',factor,base,scale:rational(n,d),system:['oz','lb'].includes(unit)?'us':'metric'}
  }
  return {unit,family,factor,base,scale:rational(factor),system:family}
}

export const toBaseQuantity = (quantity, measure) => multiplyQuantity(quantity,measure.scale.numerator,measure.scale.denominator)
export function fromBaseQuantity(quantity,unit) {
  const measure=unitMeasure(unit)
  return multiplyQuantity(quantity,measure.scale.denominator,measure.scale.numerator)
}
export function unitLabel(unit,quantity) {
  const plurals={pint:'pints',cup:'cups',can:'cans',package:'packages',sprig:'sprigs',bunch:'bunches',slice:'slices',piece:'pieces',head:'heads',stalk:'stalks',fillet:'fillets',pinch:'pinches'}
  return Object.hasOwn(plurals,unit)&&BigInt(quantity.numerator)>BigInt(quantity.denominator)?plurals[unit]:unit
}
