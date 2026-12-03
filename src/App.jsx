import { useCallback, useEffect, useRef, useState } from "react"
import { supabase, initialAuthCallbackType, initialRecoveryContext } from './supabase'
import './App.css'
import { recoveryRedirectUrl, recoveryErrorMessage, recoverySessionExpired } from './passwordRecovery'
import { loadFavorites, saveFavorites, shuffledRecipeIds, swipeAction } from './discovery'
import { discardLegacyCaches, loadPlannerCache, persistPlannerCache, nextAccountOwner, isCurrentAccount } from './accountState'
import { getPantryRecipeMatch } from './pantry'
import { refreshWeeklyMeals, rebuildShoppingList, asShoppingItem, isShoppingItemChecked, shoppingCheckIdentities, shoppingRemovalKey, isShoppingItemVisible, removeShoppingItem, restoreRemovedShoppingItems, addMissingShoppingItems, shoppingContainsIngredient } from './shoppingList'
import { shoppingDisplayLabel, shoppingDisplayGroups } from './shoppingDisplay'
import { emptyIngredientRow, getIngredientRows, formatIngredient, validateIngredientRows, ingredientReviewWarning } from './ingredients'


const allergySafeTags = [
  "Gluten-Free", "Dairy-Free", "Peanut-Free", "Tree Nut-Free",
  "Shellfish-Free", "Egg-Free", "Soy-Free",
]

function getAllergyValues(allergies) {
  // Keep legacy strings intact: never split, trim, or discard saved values.
  return Array.isArray(allergies) ? allergies : allergies == null ? [] : [allergies]
}

function getRequiredAllergyTags(allergies = []) {
  return getAllergyValues(allergies).filter((tag) => allergySafeTags.includes(tag))
}

const softPlanningTags = ["High Protein", "Anti-Inflammatory", "Low Carb", "Keto", "Mediterranean"]

function isPlanningEligible(recipe, preferences, userId) {
  const tags = recipe.diet_tags || []
  const isOwned = Boolean(userId) && recipe.user_id === userId
  return getRequiredAllergyTags(preferences.allergies).every(tag => tags.includes(tag)) &&
    (preferences.dietPreferences || []).every(tag =>
      (isOwned && softPlanningTags.includes(tag)) || tags.includes(tag)
    )
}

function plannerStorage() {
  try { return window.localStorage } catch { return null }
}

const defaultOnboardingAnswers = () => ({
  householdSize: 2,
  dietPreferences: [],
  allergies: [],
  dislikedFoods: "",
  cookingStyle: ""
})

function App() {
  const [session, setSession] = useState(null)
  const accountRef = useRef({ userId: null, generation: 0 })
  const [plannerOwner, setPlannerOwner] = useState(null)
  const userId = session?.user?.id || null
  const accountGeneration = plannerOwner?.generation ?? null
  const ownsAccount = useCallback(owner => isCurrentAccount(owner, accountRef.current), [])
  const [authReady, setAuthReady] = useState(false)
  const [authLoadError, setAuthLoadError] = useState(null)
  const [recoveryRequested, setRecoveryRequested] = useState(initialRecoveryContext.requested)
  const [recoveryUserId, setRecoveryUserId] = useState(null)
  const [recoverySucceeded, setRecoverySucceeded] = useState(false)
  const [forgotPassword, setForgotPassword] = useState(false)
  const [resetEmail, setResetEmail] = useState("")
  const [resetStatus, setResetStatus] = useState(null)
  const resetOperation = useRef(null)
  const recoveryActive = Boolean(userId && recoveryUserId === userId && !initialRecoveryContext.error)
  const pendingRecoveryCleanup = useRef(initialRecoveryContext.requested)
  const pendingAuthCallback = useRef(initialAuthCallbackType)
  const [passwordSetupUserId, setPasswordSetupUserId] = useState(null)
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [passwordSetupStatus, setPasswordSetupStatus] = useState(null)
  const passwordSetupOperation = useRef(null)
  const passwordSetupRequired = Boolean(userId && (passwordSetupUserId === userId ||
    (session.user.invited_at && session.user.user_metadata?.password_setup_complete !== true)))
  const [preferenceLoad, setPreferenceLoad] = useState(null)
  const [preferenceRetry, setPreferenceRetry] = useState(0)
  const [preferenceSave, setPreferenceSave] = useState(null)
  const [savedPreferenceSnapshot, setSavedPreferenceSnapshot] = useState(null)
  const preferenceSaveOperation = useRef(null)
  const [authEmail, setAuthEmail] = useState("")
  const [authPassword, setAuthPassword] = useState("")
  const [recipes, setRecipes] = useState([])
  const [recipeLoad, setRecipeLoad] = useState("loading")
  const recipeLoadSequence = useRef(0)
  const [recipeNotice, setRecipeNotice] = useState("")
  const [pantryLoad, setPantryLoad] = useState("loading")
  const [pantryError, setPantryError] = useState("")
  const [pantryPending, setPantryPending] = useState(false)
  const pantryOperation = useRef(null)
  const [checkedLoad, setCheckedLoad] = useState("loading")
  const [checkedError, setCheckedError] = useState("")
  const checkedOperations = useRef(new Set())
  const [checkedPending, setCheckedPending] = useState([])
  const checkedLoadOperation = useRef(null)
  const checkedReconcile = useRef(false)
  const [importing, setImporting] = useState(false)
  const importOperation = useRef(null)
  const [recipeName, setRecipeName] = useState("")
  const [ingredientRows, setIngredientRows] = useState(() => [emptyIngredientRow()])
  const [instructions, setInstructions] = useState("")
  const [dietTags, setDietTags] = useState([])
  const [viewingRecipe, setViewingRecipe] = useState(null)
  const [expandedRecipeId, setExpandedRecipeId] = useState(null)
  const [pantryAddFeedback, setPantryAddFeedback] = useState({})
  const [bestMatchFeedback, setBestMatchFeedback] = useState(null)
  const [swapOptions, setSwapOptions] = useState(null)
  const [touchStartX, setTouchStartX] = useState(null)
  const [touchEndX, setTouchEndX] = useState(null)
  const [swipingDay, setSwipingDay] = useState(null)
  const [swipeOffsetX, setSwipeOffsetX] = useState(0)
  const [imageUrl, setImageUrl] = useState("")
  const [pantryItems, setPantryItems] = useState([])
  const [pantryLoadedSession, setPantryLoadedSession] = useState(null)
  const pantrySnapshotRef = useRef({ userId: null, items: [] })
  const [weeklyMeals, setWeeklyMeals] = useState([])
  const [planFeedback, setPlanFeedback] = useState(null)
  const [plannerCacheError, setPlannerCacheError] = useState(null)
  const weeklyMealsRef = useRef(weeklyMeals)
  const [lockedDays, setLockedDays] = useState([])
  const [preferredDinnerCount, setPreferredDinnerCount] = useState(4)
  const [recommendationTarget, setRecommendationTarget] = useState("")
  const [recipeUrl, setRecipeUrl] = useState("");
  const [searchTerm, setSearchTerm] = useState("")
  const [pantrySearch, setPantrySearch] = useState("")
  const [favoriteIds, setFavoriteIds] = useState([])
  const [favoritesError, setFavoritesError] = useState(false)
  const [libraryCollection, setLibraryCollection] = useState("all")
  const [discoveryQueue, setDiscoveryQueue] = useState(null)
  const [discoveryFeedback, setDiscoveryFeedback] = useState("")
  const discoveryGesture = useRef(null)
  const discoveryAction = useRef(null)
  const [activeTab, setActiveTab] = useState("planner")
  const [category, setCategory] = useState("Dinner")
  const [shoppingList, setShoppingList] = useState({})
 const [checkedShoppingItems, setCheckedShoppingItems] = useState([])
const [onboardingStep, setOnboardingStep] = useState(1)
const [onboardingAnswers, setOnboardingAnswers] = useState(defaultOnboardingAnswers)

  const [selectedCategory, setSelectedCategory] = useState("All")
  const [imageFile, setImageFile] = useState(null)
  const weeklyResultsRef = useRef(null)
  const pendingGenerateScroll = useRef(null)
  const recipeBuilderRef = useRef(null)
  const pendingEditScroll = useRef(false)
  const recipeDraftGeneration = useRef(0)
  const recipeSaveOperation = useRef(null)
  const [recipeSaving, setRecipeSaving] = useState(false)
  const [recipeFormGeneration, setRecipeFormGeneration] = useState(0)
  const [selectedCategories, setSelectedCategories] = useState([])

  const currentShoppingItems = Object.values(shoppingList).flat().filter(isShoppingItemVisible)
  const shoppingReviewItems = Object.values(shoppingList).flat().map(asShoppingItem).filter(item => item.needsReview && !item.userRemoved)
  const checkedShoppingCount = currentShoppingItems.filter((item) =>
    isShoppingItemChecked(item, checkedShoppingItems)
  ).length

  const shoppingReady = checkedLoad === "ready" && recipeLoad === "ready" && pantryLoad === "ready"
  const plannedMealCount = weeklyMeals.filter(item => item.meal).length
  const shoppingHasRemoved = Object.values(shoppingList).flat().some(item => asShoppingItem(item).userRemoved)

  const daysOfWeek = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
const [editingRecipeId, setEditingRecipeId] = useState(null)
  useEffect(() => {
    let active = true
    let authEventReceived = false
    function transitionAccount(nextSession, event = null) {
      const nextId = nextSession?.user?.id || null
      const previous = accountRef.current
      // A delayed update/refresh must not restore the account that was just left.
      if ((event === "USER_UPDATED" || event === "TOKEN_REFRESHED") && nextId !== previous.userId) return
      if (pendingRecoveryCleanup.current) {
        pendingRecoveryCleanup.current = false
        cleanRecoveryUrl()
      }
      const callbackType = pendingAuthCallback.current
      pendingAuthCallback.current = null
      const owner = nextAccountOwner(previous, nextId)
      if (owner !== previous) {
        accountRef.current = owner
        pendingGenerateScroll.current = null
        passwordSetupOperation.current = null
        setRecoveryUserId(null)
        setRecoverySucceeded(false)
        resetOperation.current = null
        setResetStatus(null)
        setResetEmail("")
        setForgotPassword(false)
        setPasswordSetupUserId(null)
        setNewPassword("")
        setConfirmPassword("")
        setPasswordSetupStatus(null)
        setPlannerOwner(null)
        setRecipes([])
        recipeLoadSequence.current += 1
        setRecipeLoad("loading")
        setRecipeNotice("")
        setPantryLoad("loading")
        setPantryError("")
        setPantryPending(false)
        pantryOperation.current = null
        setCheckedLoad("loading")
        setCheckedError("")
        checkedOperations.current = new Set()
        setCheckedPending([])
        checkedLoadOperation.current = null
        checkedReconcile.current = false
        importOperation.current = null
        setImporting(false)
        recipeSaveOperation.current = null
        setRecipeSaving(false)
        resetRecipeDraft()
        setViewingRecipe(null)
        setExpandedRecipeId(null)
        setPantryAddFeedback({})
        setBestMatchFeedback(null)
        setSwapOptions(null)
        setPantryItems([])
        setPantryLoadedSession(null)
        pantrySnapshotRef.current = { userId: null, items: [] }
        setCheckedShoppingItems([])
        setOnboardingAnswers(defaultOnboardingAnswers())
        setOnboardingStep(1)
        setPreferenceLoad(null)
        setPreferenceRetry(0)
        preferenceSaveOperation.current = null
        setPreferenceSave(null)
        setSavedPreferenceSnapshot(null)
        setSearchTerm("")
        setPantrySearch("")
        setSelectedCategory("All")
        setCategory("Dinner")
        const favorites = loadFavorites(plannerStorage(), nextId)
        setFavoriteIds(favorites.ids)
        setFavoritesError(favorites.error)
        setLibraryCollection("all")
        setDiscoveryQueue(null)
        setDiscoveryFeedback("")
        discoveryGesture.current = null
        discoveryAction.current = null
        setActiveTab("planner")
        setTouchStartX(null)
        setTouchEndX(null)
        setSwipingDay(null)
        setSwipeOffsetX(0)
        setAuthEmail("")
        setAuthPassword("")
        const planner = loadPlannerCache(plannerStorage(), nextId)
        weeklyMealsRef.current = planner.weeklyMeals
        setWeeklyMeals(planner.weeklyMeals)
        setShoppingList(planner.shoppingList)
        setLockedDays(planner.lockedDays)
        // Existing users retain their seven-slot generation preference; never resize their cached plan.
        setPreferredDinnerCount(planner.preferredDinnerCount ?? (planner.weeklyMeals.length ? 7 : 4))
        setRecommendationTarget("")
        setPlanFeedback(null)
        setPlannerCacheError(null)
        if (nextId) setPlannerOwner(owner)
      }
      const invitedNeedsPassword = nextSession?.user.invited_at &&
        nextSession.user.user_metadata?.password_setup_complete !== true
      if (event === "PASSWORD_RECOVERY" && nextId && !initialRecoveryContext.error) {
        setRecoveryRequested(true)
        setRecoveryUserId(nextId)
        setRecoverySucceeded(false)
        cleanRecoveryUrl()
      }
      if (nextId && (invitedNeedsPassword || (event === "PASSWORD_RECOVERY" && !initialRecoveryContext.error) ||
        (callbackType === "invite" && nextSession.user.user_metadata?.password_setup_complete !== true))) {
        setPasswordSetupUserId(nextId)
      }
      setSession(nextSession)
    }
    discardLegacyCaches(plannerStorage())
    supabase.auth.getSession().then(({ data, error }) => {
      if (!active || authEventReceived) return
      setAuthLoadError(error?.message || null)
      transitionAccount(data?.session || null)
      setAuthReady(true)
    }).catch((error) => {
      if (!active || authEventReceived) return
      setAuthLoadError(error.message)
      if (pendingRecoveryCleanup.current) { pendingRecoveryCleanup.current = false; cleanRecoveryUrl() }
      setAuthReady(true)
    })

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      authEventReceived = true
      setAuthLoadError(null)
      transitionAccount(session, event)
      setAuthReady(true)
    })

    return () => {
      active = false
      listener.subscription.unsubscribe()
    }
  }, [])
  const loadPantryItems = useCallback(async (owner = accountRef.current) => {
    if (!owner.userId || !ownsAccount(owner) || pantryOperation.current) return
    const operation = {}
    pantryOperation.current = operation
    setPantryLoad("loading")
    setPantryError("")
    try {
      const { data, error } = await supabase.from("pantry_items").select("item_name").eq("user_id", owner.userId)
      if (!ownsAccount(owner)) return
      if (error) throw error
      const items = (data || []).map(item => item.item_name)
      pantrySnapshotRef.current = { userId: owner.userId, items }
      setPantryItems(items)
      setPantryLoadedSession(owner.userId)
      setPantryLoad("ready")
    } catch {
      if (ownsAccount(owner)) setPantryLoad("error")
    } finally {
      if (pantryOperation.current === operation) pantryOperation.current = null
    }
  }, [ownsAccount])
  useEffect(() => {
    loadPantryItems(accountRef.current)
  }, [userId, accountGeneration, loadPantryItems])
  useEffect(() => {
    async function rebuildForPantry() {
      if (!plannerOwner || !ownsAccount(plannerOwner) || !userId || pantryLoadedSession !== userId) return
      pantrySnapshotRef.current = { userId, items: pantryItems }
      const owner = accountRef.current
      setShoppingList((previous) => ownsAccount(owner) ? rebuildShoppingList(previous, weeklyMeals, weeklyMeals, pantryItems) : previous)
    }
    rebuildForPantry()
  }, [userId, plannerOwner, pantryLoadedSession, pantryItems, weeklyMeals, ownsAccount])
const loadCheckedShoppingItems = useCallback(async (owner = accountRef.current) => {
  if (!owner.userId || !ownsAccount(owner) || checkedLoadOperation.current) return
  const operation = {}
  checkedLoadOperation.current = operation
  setCheckedLoad("loading")
  try {
    const { data, error } = await supabase.from("checked_shopping_items").select("item_name").eq("user_id", owner.userId)
    if (!ownsAccount(owner)) return
    if (error) throw error
    setCheckedShoppingItems((data || []).map(item => item.item_name))
    setCheckedLoad("ready")
  } catch {
    if (ownsAccount(owner)) {
      setCheckedLoad("error")
      setCheckedError("Could not load checked items. Please retry before changing checks.")
    }
  } finally {
    if (checkedLoadOperation.current === operation) checkedLoadOperation.current = null
  }
}, [ownsAccount])
useEffect(() => {
  loadCheckedShoppingItems(accountRef.current)
}, [userId, accountGeneration, loadCheckedShoppingItems])

  useEffect(() => {
    if (!plannerOwner || !ownsAccount(plannerOwner)) return
    weeklyMealsRef.current = weeklyMeals
    const saved = persistPlannerCache(plannerStorage(), plannerOwner, accountRef.current, { weeklyMeals, shoppingList, lockedDays, preferredDinnerCount })
    setPlannerCacheError(saved ? null : "Your planner could not be saved safely on this device. The previous saved copy has been kept. Keep this page open and check browser storage before refreshing.")
  }, [weeklyMeals, shoppingList, lockedDays, preferredDinnerCount, plannerOwner, ownsAccount])

  useEffect(() => {
    let active = true
    async function loadPreferences() {
      const owner = accountRef.current
      if (owner.userId !== userId || (userId && owner.generation !== accountGeneration)) return
      if (!userId) {
        setOnboardingAnswers(defaultOnboardingAnswers())
        setOnboardingStep(1)
        setPreferenceLoad(null)
        return
      }
      setOnboardingAnswers(defaultOnboardingAnswers())
      setOnboardingStep(1)
      setPreferenceLoad({ userId, status: "loading" })
      try {
        const { data, error } = await supabase
          .from("user_preferences")
          .select("*")
          .eq("user_id", owner.userId)
          .maybeSingle()
        if (!active || !ownsAccount(owner)) return
        if (error) throw error
        if (data) {
          const answers = {
            householdSize: data.household_size,
            dietPreferences: data.diet_preferences || [],
            allergies: data.allergies,
            dislikedFoods: data.disliked_foods || "",
            cookingStyle: data.cooking_style || ""
          }
          setOnboardingAnswers(answers)
          setSavedPreferenceSnapshot(answers)
        }
        setOnboardingStep(data ? 0 : 1)
        setPreferenceLoad({ userId, status: "ready" })
      } catch (error) {
        if (!active || !ownsAccount(owner)) return
        console.error("Error loading preferences:", error)
        setPreferenceLoad({ userId, status: "error", message: error.message })
      }
    }
    loadPreferences()
    return () => { active = false }
  }, [userId, accountGeneration, preferenceRetry, ownsAccount])

  async function signUp() {
    const owner = accountRef.current
    const { error } = await supabase.auth.signUp({
      email: authEmail,
      password: authPassword
    })
    if (!ownsAccount(owner)) return

    if (error) {
      alert(error.message)
      console.log(error)
      return
    }

    alert("Check your email to confirm your account.")
  }

  async function login() {
    const owner = accountRef.current
    const { error } = await supabase.auth.signInWithPassword({
      email: authEmail,
      password: authPassword
    })
    if (!ownsAccount(owner)) return

    if (error) {
      alert(error.message)
      return
    }

    setAuthEmail("")
    setAuthPassword("")
  }

  async function logout() {
    if (!plannerOwner || !ownsAccount(plannerOwner)) return
    await supabase.auth.signOut()
  }

  const getRecipes = useCallback(async (owner = accountRef.current) => {
    if (!owner.userId || !ownsAccount(owner)) return
    const sequence = ++recipeLoadSequence.current
    setRecipeLoad("loading")
    try {
      const { data, error } = await supabase.from('recipes').select('*')
        .or(`user_id.eq.${owner.userId},user_id.is.null`)
      if (!ownsAccount(owner) || sequence !== recipeLoadSequence.current) return false
      if (error) throw error

      const savedRecipes = data.map((recipe) => {
        const rows = getIngredientRows(recipe)
        return {
          id: recipe.id,
          user_id: recipe.user_id,
          name: recipe.name,
          categories: recipe.categories || [],
          diet_tags: recipe.diet_tags || [],
          image_url: recipe.image_url || "",
          instructions: recipe.instructions || "",
          ingredientSource: recipe.ingredientSource || { ingredients: recipe.ingredients, ...(recipe.structured_ingredients !== undefined ? { structured_ingredients: recipe.structured_ingredients } : {}) },
          structured_ingredients: rows,
          ingredients: rows.map(formatIngredient),
        }
      })

      setRecipes(savedRecipes)
      setRecipeLoad("ready")
      setRecipeNotice("")
      const previousMeals = weeklyMealsRef.current
      if (previousMeals.length) {
        const refreshed = refreshWeeklyMeals(previousMeals, savedRecipes)
        setWeeklyMeals(refreshed)
        setShoppingList((previous) => ownsAccount(owner) ? rebuildShoppingList(previous, previousMeals, refreshed, pantrySnapshotRef.current.userId === owner.userId ? pantrySnapshotRef.current.items : []) : previous)
      }
      return true
    } catch {
      if (ownsAccount(owner) && sequence === recipeLoadSequence.current) setRecipeLoad("error")
      return false
    }
  }, [ownsAccount])
  useEffect(() => {
    const owner = accountRef.current
    if (userId && owner.userId === userId && owner.generation === accountGeneration) getRecipes(owner)
  }, [userId, accountGeneration, getRecipes])

useEffect(() => {
  if (!pendingEditScroll.current || !editingRecipeId || activeTab !== "add-recipe" || !recipeBuilderRef.current) return
  pendingEditScroll.current = false
  recipeBuilderRef.current.scrollIntoView({ behavior: "smooth", block: "start" })
}, [editingRecipeId, recipeFormGeneration, activeTab])

useEffect(() => {
  const request = pendingGenerateScroll.current
  pendingGenerateScroll.current = null
  if (!request?.owner || activeTab !== "planner" || !ownsAccount(request.owner) ||
    request.meals !== weeklyMeals || !weeklyResultsRef.current) return
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  weeklyResultsRef.current.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" })
}, [weeklyMeals, activeTab, plannerOwner, ownsAccount])

function resetRecipeDraft() {
  importOperation.current = null
  setImporting(false)
  pendingEditScroll.current = false
  recipeDraftGeneration.current += 1
  setRecipeFormGeneration(value => value + 1)
  setEditingRecipeId(null)
  setRecipeName("")
  setIngredientRows([emptyIngredientRow()])
  setInstructions("")
  setSelectedCategories([])
  setDietTags([])
  setImageUrl("")
  setImageFile(null)
  setRecipeUrl("")
  setCategory("Dinner")
}
function beginRecipeEdit(recipe) {
  if (recipeSaveOperation.current || recipe.user_id !== plannerOwner?.userId || !ownsAccount(plannerOwner)) return
  resetRecipeDraft()
  setRecipeName(recipe.name)
  const rows = getIngredientRows(recipe)
  setIngredientRows(rows.length ? rows.map(row => ({ ...row })) : [emptyIngredientRow()])
  setSelectedCategories([...(recipe.categories || [])])
  setImageUrl(recipe.image_url || "")
  setInstructions(recipe.instructions || "")
  setDietTags([...(recipe.diet_tags || [])])
  setEditingRecipeId(recipe.id)
  setActiveTab("add-recipe")
  pendingEditScroll.current = true
}
function cancelRecipeEdit() {
  if (recipeSaveOperation.current) return
  resetRecipeDraft()
}
async function uploadRecipeImage(file, owner) {
  if (!ownsAccount(owner) || !file) return ""
  const fileName = `${owner.userId}/${Date.now()}-${file.name}`
  const { error } = await supabase.storage.from("recipe-images").upload(fileName, file)
  if (!ownsAccount(owner)) return ""
  if (error) throw new Error(`Image upload failed. Your recipe was not saved. ${error.message}`)
  const { data } = supabase.storage.from("recipe-images").getPublicUrl(fileName)
  return data.publicUrl
}
async function importRecipeFromUrl() {
  const owner = plannerOwner
  if (!owner?.userId || !ownsAccount(owner) || recipeSaveOperation.current) return
  if (!recipeUrl.trim()) {
    alert("Paste a recipe URL first.")
    return
  }
  const generation = ++recipeDraftGeneration.current
  const operation = {}
  importOperation.current = operation
  setImporting(true)
  try {
    const { data, error } = await supabase.functions.invoke("import-recipe", {
      body: { url: recipeUrl },
      timeout: 80_000,
    })
    if (!ownsAccount(owner) || recipeDraftGeneration.current !== generation) return
    if (error || !data || typeof data !== "object") throw new Error("Could not import that recipe.")
    const importedIngredients = data.ingredients ?? []
    if ((typeof importedIngredients !== "string" && !Array.isArray(importedIngredients)) ||
        (Array.isArray(importedIngredients) && importedIngredients.some(item => typeof item !== "string")) ||
        (data.name != null && typeof data.name !== "string")) throw new Error("Could not import that recipe.")
    const importedRows = getIngredientRows({ ingredients: importedIngredients })
    // Only a successful import replaces the draft; imports always create new recipes.
    resetRecipeDraft()
    setRecipeName(data.name || "")
    setIngredientRows(importedRows.length ? importedRows : [emptyIngredientRow()])
    setInstructions(Array.isArray(data.instructions) ? data.instructions.join("\n\n") : "")
    setImageUrl(data.image || "")
  } catch (error) {
    if (!ownsAccount(owner) || recipeDraftGeneration.current !== generation) return
    console.error(error)
    alert("Could not import that recipe.")
  } finally {
    if (importOperation.current === operation) {
      importOperation.current = null
      setImporting(false)
    }
  }
}
async function addRecipe() {
  const owner = plannerOwner
  if (!owner?.userId || !ownsAccount(owner) || recipeSaveOperation.current) return
  if (editingRecipeId && !recipes.some(recipe => recipe.id === editingRecipeId && recipe.user_id === owner.userId)) {
    alert("You can only edit your own recipes.")
    return
  }
  const { rows, error: ingredientError } = validateIngredientRows(ingredientRows)
  if (!recipeName.trim() || ingredientError) {
    alert(ingredientError || "Please enter a recipe name.")
    return
  }
  const isNewRecipe = !editingRecipeId
  const operation = {}
  recipeSaveOperation.current = operation
  setRecipeSaving(true)
  recipeDraftGeneration.current += 1 // Any pending import belongs to the pre-save draft.
  try {
    let uploadedImageUrl = imageUrl
    if (imageFile) uploadedImageUrl = await uploadRecipeImage(imageFile, owner)
    if (!ownsAccount(owner)) return
    const payload = {
      name: recipeName,
      ingredients: rows.map(formatIngredient).join(", "),
      structured_ingredients: rows,
      instructions,
      categories: selectedCategories,
      image_url: uploadedImageUrl,
      diet_tags: dietTags,
    }
    const { data, error } = editingRecipeId
      ? await supabase.from('recipes').update(payload).eq('id', editingRecipeId).eq('user_id', owner.userId).select("*")
      : await supabase.from('recipes').insert([{ ...payload, user_id: owner.userId }]).select("*")
    if (!ownsAccount(owner)) return
    if (error) throw error
    if (!data?.length) throw new Error("Your recipe was not saved. It may no longer be available to edit.")
    // The write succeeded. A list-refresh failure must not be reported as a save failure.
    const refreshed = await getRecipes(owner)
    if (!ownsAccount(owner)) return
    resetRecipeDraft()
    if (isNewRecipe) {
      setSearchTerm("")
      setSelectedCategory("All")
    }
    setActiveTab("recipes")
    if (!refreshed) {
      setRecipeNotice("Your recipe was saved, but the recipe list could not refresh. Please retry loading recipes.")
      return
    }
    setRecipeNotice("")
  } catch (error) {
    if (!ownsAccount(owner)) return
    console.error(error)
    alert(error.message || "Could not save that recipe. Your draft has been preserved.")
  } finally {
    if (recipeSaveOperation.current === operation) {
      recipeSaveOperation.current = null
      setRecipeSaving(false)
    }
  }
}
async function deleteRecipe(id) {
  const owner = plannerOwner
  if (!owner?.userId || !ownsAccount(owner) || recipeSaveOperation.current) return
  const recipe = recipes.find(item => item.id === id && item.user_id === owner.userId)
  if (!recipe) return
  const scheduledDays = weeklyMealsRef.current.filter(item => item.meal?.id === id).map(item => item.day)
  const confirmation = `Delete "${recipe.name}"? This cannot be undone.${scheduledDays.length
    ? ` This will also remove it from your plan for ${scheduledDays.map(dinnerLabel).join(", ")} and unlock those dinners.` : ""}`
  if (!window.confirm(confirmation)) return
  const generation = recipeDraftGeneration.current
  try {
    const { data, error } = await supabase.from('recipes').delete().eq('id', id).eq('user_id', owner.userId).select("id")
    if (!ownsAccount(owner)) return
    if (error) throw error
    if (!data?.some(item => item.id === id)) throw new Error("Recipe was not deleted. It may no longer be available to delete.")
    setRecipes(current => current.filter(item => item.id !== id))
    // Read the latest plan at completion, not the snapshot from the Delete click.
    const previousMeals = weeklyMealsRef.current
    const affectedDays = previousMeals.filter(item => item.meal?.id === id).map(item => item.day)
    if (affectedDays.length) {
      const updatedMeals = previousMeals.map(item => item.meal?.id === id ? { ...item, meal: null } : item)
      weeklyMealsRef.current = updatedMeals
      setWeeklyMeals(updatedMeals)
      setLockedDays(current => current.filter(day => !affectedDays.includes(day)))
      setShoppingList(previous => ownsAccount(owner)
        ? rebuildShoppingList(previous, previousMeals, updatedMeals, pantrySnapshotRef.current.items) : previous)
      setPlanFeedback(`"${recipe.name}" was removed from ${affectedDays.map(day => `Dinner ${previousMeals.findIndex(item => item.day === day) + 1}`).join(", ")}. Those dinners are now empty and unlocked.`)
    }
    setViewingRecipe(current => current?.id === id ? null : current)
    setExpandedRecipeId(current => current === id ? null : current)
    if (editingRecipeId === id && recipeDraftGeneration.current === generation) resetRecipeDraft()
  } catch (error) {
    if (!ownsAccount(owner)) return
    console.error(error)
    alert(error.message || "Could not delete that recipe.")
  }
}
function toggleDayLock(day) {
  if (lockedDays.includes(day)) {
    setLockedDays(lockedDays.filter((lockedDay) => lockedDay !== day))
  } else {
    setLockedDays([...lockedDays, day])
  }
}
  function dinnerLabel(slot) {
    const index = weeklyMeals.findIndex(item => item.day === slot)
    return index >= 0 ? `Dinner ${index + 1}` : "Dinner"
  }

  function changeDinnerCount(value) {
    if (!plannerOwner || !ownsAccount(plannerOwner)) return
    const count = Number(value)
    if (Number.isInteger(count) && count >= 1 && count <= 7) setPreferredDinnerCount(count)
  }

  function commitDinnerPlan(meals) {
    const previousMeals = weeklyMealsRef.current
    weeklyMealsRef.current = meals
    setWeeklyMeals(meals)
    setShoppingList(previous => rebuildShoppingList(previous, previousMeals, meals, pantryItems))
    setPlanFeedback(null)
  }

  function addDinner() {
    if (!plannerOwner || !ownsAccount(plannerOwner)) return
    const meals = weeklyMealsRef.current
    if (meals.length >= 7) return
    const used = new Set(meals.filter(item => item.meal).map(item => item.meal.id))
    const candidates = recipes.filter(recipe => !used.has(recipe.id) && meetsPlanningPreferences(recipe))
    if (!candidates.length) {
      setPlanFeedback("No additional suitable recipe is available without repeating a planned dinner. Your plan was kept unchanged.")
      return
    }
    const day = daysOfWeek.find(slot => !meals.some(item => item.day === slot))
    commitDinnerPlan([...meals, { day, meal: candidates[Math.floor(Math.random() * candidates.length)] }])
  }

  function removeDinner(slot) {
    if (!plannerOwner || !ownsAccount(plannerOwner)) return
    const meals = weeklyMealsRef.current
    if (!meals.some(item => item.day === slot)) return
    if (lockedDays.includes(slot) && !window.confirm(`Remove locked ${dinnerLabel(slot)}? This removes its recipe from the plan and unlocks it.`)) return
    commitDinnerPlan(meals.filter(item => item.day !== slot))
    setLockedDays(current => current.filter(day => day !== slot))
    if (recommendationTarget === slot) setRecommendationTarget("")
    setSwipingDay(null)
    setSwipeOffsetX(0)
  }

  function generateWeeklyMeals() {
    if (!plannerOwner || !ownsAccount(plannerOwner)) return
    pendingGenerateScroll.current = null
    if (weeklyMeals.length > preferredDinnerCount) {
      setPlanFeedback(`Your plan has ${weeklyMeals.length} dinners. Remove specific dinners to reach ${preferredDinnerCount}, or select a larger dinner count. No dinners were removed.`)
      return
    }
    if (!recipes.length) {
      setPlanFeedback("Dinnerlyst does not currently have recipes available to build the plan. Your existing plan was kept unchanged.")
      return
    }
    const slots = weeklyMeals.map(item => item.day)
    for (const slot of daysOfWeek) {
      if (slots.length >= preferredDinnerCount) break
      if (!slots.includes(slot)) slots.push(slot)
    }
    const usedRecipeIds = new Set(weeklyMeals.filter(item => lockedDays.includes(item.day) && item.meal).map(item => item.meal.id))
    const meals = slots.map(day => {
      const existing = weeklyMeals.find(item => item.day === day)
      if (lockedDays.includes(day) && existing) return existing
      const pool = recipes.filter(recipe => !usedRecipeIds.has(recipe.id) && meetsPlanningPreferences(recipe))
      if (!pool.length) return { day, meal: null }
      const meal = pool[Math.floor(Math.random() * pool.length)]
      usedRecipeIds.add(meal.id)
      return { day, meal }
    })
    if (meals.some(item => !item.meal)) {
      setPlanFeedback(`Could not fill all ${preferredDinnerCount} dinners with different recipes matching your preferences and restrictions. Your existing plan and locked dinners were kept unchanged. Try fewer dinners or unlock an empty dinner.`)
      return
    }
    const changed = meals.length !== weeklyMeals.length || meals.some(item => item.meal.id !== weeklyMeals.find(old => old.day === item.day)?.meal?.id)
    if (changed && activeTab === "planner") pendingGenerateScroll.current = { owner: plannerOwner, meals }
    commitDinnerPlan(meals)
  }
function handleTouchStart(e, day) {
  setSwipingDay(day)
  setTouchEndX(null)
  setTouchStartX(e.targetTouches[0].clientX)
}
function handleTouchMove(e) {
  const currentX = e.targetTouches[0].clientX
  setTouchEndX(currentX)

  if (touchStartX !== null) {
    setSwipeOffsetX(currentX - touchStartX)
  }
}
function handleTouchEnd(e, day) {
  if (touchStartX === null) return

  const endX = e.changedTouches[0].clientX
  const distance = touchStartX - endX

  if (distance > 100) {
    regenerateMeal(day)
  }

  setSwipeOffsetX(0)
  setSwipingDay(null)
}
 function regenerateMeal(dayToChange) {
  if (recipes.length === 0) {
    setPlanFeedback(lockedDays.includes(dayToChange)
      ? `${dinnerLabel(dayToChange)} is locked. Unlock it to choose another meal.`
      : "Dinnerlyst does not currently have recipes available to choose an alternative. Your existing plan was kept unchanged.")
    return
  }

  if (lockedDays.includes(dayToChange)) {
    setPlanFeedback(`${dinnerLabel(dayToChange)} is locked. Unlock it to choose another meal.`)
    return
  }
  const currentMeal = weeklyMeals.find(
  (item) => item.day === dayToChange
)?.meal
const usedRecipeIds = new Set(
  weeklyMeals
    .filter((item) => item.day !== dayToChange)
    .map((item) => item.meal?.id)
    .filter(Boolean)
)
const options = recipes
  .filter(
  (recipe) =>
    recipe.id !== currentMeal?.id &&
    !usedRecipeIds.has(recipe.id)
)
  .sort(() => Math.random() - 0.5)
  .slice(0, 3)

//setSwapOptions({
//  day: dayToChange,
//  recipes: options
// })

// return

  let replacedMeal = false
  const updatedMeals = weeklyMeals.map((item) => {
  if (item.day === dayToChange) {
    const availableRecipes = recipes.filter(
      (recipe) =>
        recipe.id !== currentMeal?.id &&
        !usedRecipeIds.has(recipe.id)
    )

    if (availableRecipes.length === 0) return item
const matchingRecipes = availableRecipes.filter(meetsPlanningPreferences)

const recipePool = matchingRecipes
if (recipePool.length === 0) return item

    const randomIndex = Math.floor(
      Math.random() * recipePool.length
    )

    replacedMeal = true
    return {
      day: item.day,
      meal: recipePool[randomIndex]
    }
  }

  return item
})

  setPlanFeedback(replacedMeal ? null :
    `No alternative recipe is available for ${dinnerLabel(dayToChange)} that matches your preferences and restrictions without repeating another planned meal. ${currentMeal ? "Your current meal was kept." : "Your plan was kept unchanged."}`)
  setWeeklyMeals(updatedMeals)
  createShoppingList(updatedMeals)
}
function meetsPlanningPreferences(recipe) {
  return isPlanningEligible(recipe, onboardingAnswers, userId)
}
function cookTonight(recipe, destination) {
  if (!recipe || !plannerOwner || !ownsAccount(plannerOwner)) return
  const currentRecipe = recipes.find(item => item.id === recipe.id)
  if (!currentRecipe || !meetsPlanningPreferences(currentRecipe)) {
    alert("This recipe no longer matches your meal preferences or restrictions.")
    return
  }
  if (!destination) {
    alert("Choose Add as Dinner or select a dinner to replace.")
    return
  }
  const meals = weeklyMealsRef.current
  if (destination === "add" && meals.length >= 7) {
    alert("Your plan already has seven dinners. Choose a dinner to replace or remove one first.")
    return
  }
  if (destination !== "add" && !meals.some(item => item.day === destination)) {
    alert("That dinner is no longer in your plan. Choose a dinner to replace.")
    return
  }
  if (destination !== "add" && lockedDays.includes(destination)) {
    alert(`${dinnerLabel(destination)} is locked. Unlock it before replacing it.`)
    return
  }
  if (meals.some(item => item.meal?.id === currentRecipe.id)) {
    alert("This recipe is already planned as a dinner.")
    return
  }
  const slot = destination === "add" ? daysOfWeek.find(day => !meals.some(item => item.day === day)) : destination
  commitDinnerPlan(destination === "add" ? [...meals, { day: slot, meal: currentRecipe }] :
    meals.map(item => item.day === slot ? { ...item, meal: currentRecipe } : item))
  setRecommendationTarget("")
  return true
}
const eligibleDiscoveryRecipes = recipes.filter(meetsPlanningPreferences)
const discoveryRecipe = recipeLoad === "ready" && discoveryQueue
  ? discoveryQueue.map(id => eligibleDiscoveryRecipes.find(recipe => recipe.id === id)).find(Boolean) : null
const libraryRecipes = recipes.filter(recipe =>
  (libraryCollection !== "favorites" || favoriteIds.includes(recipe.id)) &&
  recipe.name.toLowerCase().includes(searchTerm.toLowerCase()) &&
  (selectedCategory === "All" || (recipe.categories || []).includes(selectedCategory)))
useEffect(() => {
  if (activeTab !== "mix-it-up" || recipeLoad !== "ready") return
  if (discoveryQueue === null) setDiscoveryQueue(shuffledRecipeIds(eligibleDiscoveryRecipes))
  else {
    const valid = new Set(eligibleDiscoveryRecipes.map(recipe => recipe.id))
    if (discoveryQueue.some(id => !valid.has(id))) setDiscoveryQueue(discoveryQueue.filter(id => valid.has(id)))
  }
}, [activeTab, recipeLoad, recipes, onboardingAnswers, discoveryQueue])
useEffect(() => {
  discoveryGesture.current = null
  discoveryAction.current = null
}, [discoveryRecipe?.id, activeTab])
function retryFavorites() {
  if (!plannerOwner || !ownsAccount(plannerOwner)) return
  const loaded = loadFavorites(plannerStorage(), userId)
  setFavoriteIds(loaded.ids)
  setFavoritesError(loaded.error)
}
function discover(action, recipe = discoveryRecipe) {
  if (!plannerOwner || !ownsAccount(plannerOwner) || !recipe || recipe.id !== discoveryRecipe?.id ||
      recipeLoad !== "ready" || discoveryAction.current === recipe.id) return
  discoveryAction.current = recipe.id
  if (action === "love") {
    if (favoritesError) { discoveryAction.current = null; return }
    const saved = loadFavorites(plannerStorage(), userId)
    if (saved.error) {
      setFavoritesError(true)
      discoveryAction.current = null
      return
    }
    const ids = [...new Set([...saved.ids, recipe.id])]
    if (!saveFavorites(plannerStorage(), plannerOwner, accountRef.current, ids)) {
      setFavoritesError(true)
      setDiscoveryFeedback("Could not save your favorite on this browser. Your plan has not changed.")
      discoveryAction.current = null
      return
    }
    setFavoriteIds(ids)
    setDiscoveryFeedback(`Loved ${recipe.name}. Saved to Favorites on this browser.`)
  } else if (action === "add") {
    if (!cookTonight(recipe, "add")) { discoveryAction.current = null; return }
    setDiscoveryFeedback(`Added ${recipe.name} to your dinner plan.`)
  } else if (action === "pass") setDiscoveryFeedback("Passed. You can discover this recipe again in a new browsing session.")
  else { discoveryAction.current = null; return }
  setDiscoveryQueue(queue => queue.filter(id => id !== recipe.id))
}
function startDiscoverySwipe(event) {
  discoveryGesture.current = null
  if (event.target.closest?.('button, a, input, select') || event.touches.length !== 1) return
  const touch = event.touches[0]
  discoveryGesture.current = { x: touch.clientX, y: touch.clientY, id: discoveryRecipe?.id, owner: plannerOwner }
}
function finishDiscoverySwipe(event) {
  const start = discoveryGesture.current
  discoveryGesture.current = null
  if (!start || !ownsAccount(start.owner) || start.id !== discoveryRecipe?.id) return
  const action = swipeAction(start, event.changedTouches[0])
  if (action) discover(action)
}
async function changePantryItem(item, remove = false, clearInput = false) {
  const owner = plannerOwner
  if (!owner?.userId || !ownsAccount(owner) || pantryOperation.current || pantryLoad !== "ready") return
  if (!item || (!remove && pantryItems.includes(item))) return
  const operation = {}
  pantryOperation.current = operation
  setPantryPending(true)
  setPantryError("")
  try {
    const query = supabase.from("pantry_items")
    const { error } = remove
      ? await query.delete().eq("user_id", owner.userId).eq("item_name", item)
      : await query.insert({ user_id: owner.userId, item_name: item })
    if (!ownsAccount(owner)) return
    if (error) throw error
    setPantryItems(current => remove ? current.filter(value => value !== item) : [...new Set([...current, item])])
    if (clearInput) setPantrySearch(current => current.trim() === item ? "" : current)
  } catch {
    if (ownsAccount(owner)) setPantryError(remove ? "Could not remove that ingredient. Please try again." : "Could not add that ingredient. Your entry is still here. Please try again.")
  } finally {
    if (pantryOperation.current === operation) {
      pantryOperation.current = null
      setPantryPending(false)
    }
  }
}
async function changeShoppingCheck(ingredient, checked) {
  const owner = plannerOwner
  const key = asShoppingItem(ingredient).key
  const operations = checkedOperations.current
  if (!owner?.userId || !ownsAccount(owner) || checkedLoad !== "ready" || checkedLoadOperation.current || checkedReconcile.current || operations.has(key)) return
  operations.add(key)
  setCheckedPending([...operations])
  setCheckedError("")
  try {
    if (checked) {
      const { error } = await supabase.from("checked_shopping_items").insert({ user_id: owner.userId, item_name: key })
      if (!ownsAccount(owner)) return
      if (error) throw error
      setCheckedShoppingItems(current => [...new Set([...current, key])])
    } else {
      const identities = shoppingCheckIdentities(ingredient)
      // Keep exact equality for canonical keys and every existing legacy alias.
      for (const identity of identities) {
        if (!ownsAccount(owner)) return
        const { error } = await supabase.from("checked_shopping_items").delete().eq("user_id", owner.userId).eq("item_name", identity)
        if (!ownsAccount(owner)) return
        if (error) throw error
      }
      setCheckedShoppingItems(current => current.filter(item => !identities.includes(item)))
    }
  } catch {
    if (ownsAccount(owner)) {
      setCheckedError(checked ? "Could not save that check. Please try again." : "Could not finish unchecking that item. Checked items are being reloaded; please review and try again.")
      if (!checked) {
        // Other in-flight item writes must settle before an authoritative reload.
        checkedReconcile.current = true
      }
    }
  } finally {
    operations.delete(key)
    if (ownsAccount(owner)) {
      setCheckedPending([...operations])
      if (!operations.size && checkedReconcile.current) {
        checkedReconcile.current = false
        await loadCheckedShoppingItems(owner)
      }
    }
  }
}
function createShoppingList(meals) {
  setShoppingList((previous) => rebuildShoppingList(previous, weeklyMeals, meals, pantryItems))
}
const plannedRecipeIds = new Set(weeklyMeals.map(item => item.meal?.id))
const pantryMatches = recipes
  .filter(recipe => meetsPlanningPreferences(recipe) && !plannedRecipeIds.has(recipe.id))
  .map(recipe => getPantryRecipeMatch(recipe, pantryItems))
  .filter(recipe => recipe.totalCount > 0 && recipe.matchedCount > 0)
  .sort((a, b) => b.matchPercentage - a.matchPercentage)
  const pantryViewMatches = recipes
    .map(recipe => getPantryRecipeMatch(recipe, pantryItems))
    .filter(recipe => recipe.totalCount > 0 && recipe.matchedCount / recipe.totalCount >= 0.5)
    .sort((a, b) => b.matchedCount - a.matchedCount)
  const addMissingToShoppingList = (missingIngredients) => {
    const owner = plannerOwner
    if (!owner?.userId || !ownsAccount(owner)) return
    setShoppingList(previous => ownsAccount(owner)
      ? addMissingShoppingItems(previous, missingIngredients, weeklyMealsRef.current,
        pantrySnapshotRef.current.userId === owner.userId ? pantrySnapshotRef.current.items : []) : previous)
  }
  function removeShoppingEntry(ingredient) {
    const owner = plannerOwner
    if (!owner?.userId || !ownsAccount(owner)) return
    setShoppingList(previous => ownsAccount(owner) ? removeShoppingItem(previous, ingredient) : previous)
  }
  function restoreShoppingEntries() {
    const owner = plannerOwner
    if (!owner?.userId || !ownsAccount(owner)) return
    setShoppingList(previous => ownsAccount(owner)
      ? restoreRemovedShoppingItems(previous, weeklyMealsRef.current,
        pantrySnapshotRef.current.userId === owner.userId ? pantrySnapshotRef.current.items : []) : previous)
  }
  function cleanRecoveryUrl(done = false) {
    // No callback tokens or provider error descriptions remain in the address bar.
    window.history.replaceState(null, "", window.location.pathname + (done ? "" : "?auth=recovery"))
  }
  function closeRecoveryRequest() {
    resetOperation.current = null
    setResetStatus(null)
    setResetEmail("")
    setForgotPassword(false)
    setRecoveryRequested(false)
    setRecoveryUserId(null)
    setPasswordSetupUserId(null)
    setPasswordSetupStatus(null)
    setNewPassword("")
    setConfirmPassword("")
    cleanRecoveryUrl(true)
  }
  async function requestPasswordReset(event) {
    event.preventDefault()
    if (resetOperation.current) return
    const email = resetEmail.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setResetStatus({ status: "error", message: "Enter a valid email address." })
      return
    }
    const operation = {}
    resetOperation.current = operation
    setResetStatus({ status: "sending" })
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: recoveryRedirectUrl(window.location.origin),
      })
      if (resetOperation.current !== operation) return
      if (error) throw error
      setResetEmail("")
      setResetStatus({ status: "sent" })
    } catch (error) {
      if (resetOperation.current === operation) setResetStatus({ status: "error", message: recoveryErrorMessage(error, true) })
    } finally {
      if (resetOperation.current === operation) resetOperation.current = null
    }
  }
  async function completePasswordSetup() {
    const owner = plannerOwner
    if (!owner?.userId || !ownsAccount(owner) || !passwordSetupRequired || passwordSetupOperation.current || (recoveryRequested && !recoveryActive)) return
    if (newPassword.length < 8) {
      setPasswordSetupStatus({ status: "error", message: "Use at least 8 characters for your password." })
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordSetupStatus({ status: "error", message: "Passwords do not match." })
      return
    }
    const recovering = recoveryRequested && recoveryActive
    const needsMarker = !recovering || Boolean(session.user.invited_at && session.user.user_metadata?.password_setup_complete !== true)
    const operation = {}
    passwordSetupOperation.current = operation
    setPasswordSetupStatus({ status: "saving" })
    try {
      const { data, error } = await supabase.auth.updateUser({
        password: newPassword,
        ...(needsMarker ? { data: { password_setup_complete: true } } : {}),
      })
      if (!ownsAccount(owner) || passwordSetupOperation.current !== operation) return
      if (error) throw error
      if (data.user?.id !== owner.userId || (needsMarker && data.user.user_metadata?.password_setup_complete !== true)) {
        throw new Error("Could not complete password setup. Please try again.")
      }
      setSession(current => current?.user.id === owner.userId ? { ...current, user: data.user } : current)
      setPasswordSetupUserId(null)
      setNewPassword("")
      setConfirmPassword("")
      setPasswordSetupStatus(null)
      if (recovering) { setRecoverySucceeded(true); cleanRecoveryUrl(true) }
    } catch (error) {
      if (!ownsAccount(owner) || passwordSetupOperation.current !== operation) return
      if (recovering && recoverySessionExpired(error)) {
        setRecoveryUserId(null)
        setNewPassword("")
        setConfirmPassword("")
      }
      setPasswordSetupStatus({ status: "error", message: recoveryErrorMessage(error) })
    } finally {
      if (passwordSetupOperation.current === operation) passwordSetupOperation.current = null
    }
  }
  if (!authReady || (session && (plannerOwner?.userId !== userId))) {
    return <div className="app" role="status">Loading Dinnerlyst…</div>
  }
  if (forgotPassword || (recoveryRequested && !recoveryActive && authReady)) {
    const sending = resetStatus?.status === "sending"
    return <div className="app"><section className="card auth-card recovery-card">
      <h1>{recoveryRequested ? "Reset link unavailable" : "Forgot your password?"}</h1>
      <p>{recoveryRequested ? "This link is invalid, expired, already used, or no longer available after a refresh. Request a new link to continue securely." : "Enter your account email and we’ll send a secure password-reset link."}</p>
      <form className="form" noValidate onSubmit={requestPasswordReset}>
        <label htmlFor="reset-email">Email address</label>
        <input id="reset-email" type="email" autoComplete="email" required disabled={sending}
          value={resetEmail} onChange={event => setResetEmail(event.target.value)} />
        <button className="primary-button" type="submit" disabled={sending}>{sending ? "Sending…" : "Send reset email"}</button>
        {resetStatus?.status === "sent" && <p role="status">If an account exists for that email, a password-reset link has been requested. Check your inbox and spam folder. Use the newest link.</p>}
        {sending && <p role="status">Requesting your reset email…</p>}
        {resetStatus?.status === "error" && <p role="alert">{resetStatus.message}</p>}
      </form>
      <button type="button" className="secondary-button" disabled={sending} onClick={closeRecoveryRequest}>{session ? "Back to Dinnerlyst" : "Back to login"}</button>
    </section></div>
  }
  if (recoveryRequested && recoverySucceeded) {
    return <div className="app"><section className="card auth-card recovery-card">
      <h1>Password updated</h1><p>Your new password is ready. Use it the next time you sign in.</p>
      <button className="primary-button" type="button" onClick={() => { setRecoveryRequested(false); setRecoverySucceeded(false); setRecoveryUserId(null) }}>Continue to Dinnerlyst</button>
    </section></div>
  }
  if (authLoadError) {
    return <div className="app" role="alert">
      <p>Could not load your sign-in session. Please try again.</p>
      <button className="primary-button" onClick={() => window.location.reload()}>Retry</button>
    </div>
  }
  if (session && passwordSetupRequired) {
    const saving = passwordSetupStatus?.status === "saving"
    return <div className="app">
      <section className="card auth-card recovery-card">
        <h1>{recoveryRequested ? "Reset Your Password" : "Set Your Password"}</h1>
        <p>{recoveryRequested ? "Choose your new password. Use at least 8 characters, and meet any stronger account password requirements." : "Choose a password to finish setting up your account. Use at least 8 characters."}</p>
        <form className="form" noValidate onSubmit={event => { event.preventDefault(); return completePasswordSetup() }}>
          <fieldset disabled={saving} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
            <label htmlFor="setup-password">Password</label>
            <input id="setup-password" type="password" autoComplete="new-password" minLength={8} required
              value={newPassword} onChange={event => setNewPassword(event.target.value)} />
            <label htmlFor="setup-confirm-password">Confirm Password</label>
            <input id="setup-confirm-password" type="password" autoComplete="new-password" minLength={8} required
              value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} />
            <button className="primary-button" type="submit" disabled={saving}>{saving ? "Saving..." : "Set Password"}</button>
          </fieldset>
          {saving && <p role="status">Saving your password…</p>}
          {passwordSetupStatus?.status === "error" && <p role="alert">{passwordSetupStatus.message}</p>}
        </form>
      </section>
    </div>
  }
  if (session && (preferenceLoad?.userId !== userId || preferenceLoad.status === "loading")) {
    return <div className="app" role="status">Loading Dinnerlyst…</div>
  }
  if (session && preferenceLoad?.status === "error") {
    return <div className="app" role="alert">
      <p>Could not load your preferences. Please try again.</p>
      <button className="primary-button" onClick={() => {
        setPreferenceLoad(null)
        setPreferenceRetry((current) => current + 1)
      }}>Retry</button>
    </div>
  }
  if (!session) {
    return (
      <div className="app">
        <header className="hero">
          <h1>Dinnerlyst</h1>
          <p>Log in or create an account to save your recipes.</p>
        </header>
       
        

        <section className="card auth-card">
          <h2>Account</h2>

          <div className="form">
            <input
              type="email"
              placeholder="Email"
              value={authEmail}
              onChange={(e) => setAuthEmail(e.target.value)}
            />

            <input
              type="password"
              placeholder="Password"
              value={authPassword}
              onChange={(e) => setAuthPassword(e.target.value)}
            />

            <button className="primary-button" onClick={login}>
              Log In
            </button>

            <button className="secondary-button" onClick={signUp}>
              Sign Up
            </button>
            <button type="button" className="forgot-password-link" onClick={() => { setForgotPassword(true); setResetEmail(authEmail); setAuthPassword(""); setResetStatus(null) }}>Forgot password?</button>
          </div>
        </section>
      </div>
    )
  }
  const savePreferences = async (owner = plannerOwner) => {
    if (!owner?.userId || !ownsAccount(owner) || preferenceSaveOperation.current) return false
    const operation = {}
    const snapshot = onboardingAnswers
    preferenceSaveOperation.current = operation
    setPreferenceSave({ status: "saving", snapshot })
    try {
      const { error } = await supabase
        .from("user_preferences")
        .upsert({
          user_id: owner.userId,
          household_size: snapshot.householdSize,
          diet_preferences: snapshot.dietPreferences,
          allergies: snapshot.allergies,
          disliked_foods: snapshot.dislikedFoods,
          cooking_style: snapshot.cookingStyle
        }, { onConflict: "user_id" })
      if (!ownsAccount(owner) || preferenceSaveOperation.current !== operation) return false
      if (error) throw error
      setSavedPreferenceSnapshot(snapshot)
      setPreferenceSave({ status: "success", snapshot })
      return true
    } catch (error) {
      if (!ownsAccount(owner) || preferenceSaveOperation.current !== operation) return false
      console.error("Error saving preferences:", error)
      setPreferenceSave({ status: "error", message: "Could not save your preferences. Your changes are still here. Please try again." })
      return false
    } finally {
      if (preferenceSaveOperation.current === operation) preferenceSaveOperation.current = null
    }
  }

  const updatePreferences = async () => {
    await savePreferences()
  }
  const preferencesSaving = preferenceSave?.status === "saving"
  function renderPreferenceSaveStatus() {
    const hasUnsavedChanges = savedPreferenceSnapshot !== null &&
      JSON.stringify(savedPreferenceSnapshot) !== JSON.stringify(onboardingAnswers)
    if (preferenceSave?.status === "saving") return <p role="status">Saving your preferences…</p>
    if (preferenceSave?.status === "error") return <>
      <p role="alert">{preferenceSave.message}</p>
      {hasUnsavedChanges && <p role="status">You have unsaved changes.</p>}
    </>
    if (hasUnsavedChanges) return <p role="status">You have unsaved changes.</p>
    if (preferenceSave?.status === "success") return <p role="status">✓ Preferences saved</p>
    return null
  }
 function renderCheckedStatus() {
    return <>
      {checkedLoad === "loading" && <p role="status">Loading checked items…</p>}
      {checkedError && <div role="alert"><p>{checkedError}</p><button className="small-button" disabled={checkedLoad === "loading" || checkedPending.length > 0} onClick={() => { setCheckedError(""); loadCheckedShoppingItems() }}>Retry checked items</button></div>}
    </>
  }
 function renderRestrictionFields() {
    const values = getAllergyValues(onboardingAnswers.allergies)
    const unsupported = values.map((value, index) => ({ value, index }))
      .filter(({ value }) => !allergySafeTags.includes(value))
    return (
      <div className="onboarding-field">
        <h3>Food allergies &amp; restrictions</h3>
        <p>Select any that Dinnerlyst should avoid when planning your meals.</p>
        <div className="diet-options" role="group" aria-label="Food allergies & restrictions">
          {allergySafeTags.map(tag => (
            <button key={tag} type="button"
              className={values.includes(tag) ? "diet-option selected" : "diet-option"}
              aria-pressed={values.includes(tag)}
              onClick={() => setOnboardingAnswers(previous => {
                const saved = getAllergyValues(previous.allergies)
                return { ...previous, allergies: saved.includes(tag)
                  ? saved.filter(value => value !== tag) : [...saved, tag] }
              })}>
              {tag}
            </button>
          ))}
        </div>
        {unsupported.map(({ value, index }) => (
          <div key={index}>
            <p>Not currently supported: {value === "" ? "(empty saved value)" : String(value)}</p>
            <p>Dinnerlyst can't reliably filter this restriction yet.</p>
            <button type="button" aria-label={`Remove unsupported restriction: ${String(value)}`}
              onClick={() => setOnboardingAnswers(previous => ({
                ...previous,
                allergies: getAllergyValues(previous.allergies).filter((_, at) => at !== index)
              }))}>
              Remove
            </button>
          </div>
        ))}
      </div>
    )
  }
 if (onboardingStep === 1) {
  return (
    <div>
      <h1>Welcome to Dinnerlyst 🌿</h1>
      <p>Let's make meal planning fit your household.</p>

      <div className="onboarding-card">
        <h2>Who are we cooking for?</h2>
        <p>How many people are you feeding?</p>
        <p>Saved for reference. Recipe and shopping-list quantities are not currently adjusted for household size.</p>

        <div className="household-counter">
          <button
           onClick={() =>
  setOnboardingAnswers({
    ...onboardingAnswers,
    householdSize: Math.max(1, onboardingAnswers.householdSize - 1)
  })
}
          >
            −
          </button>

         <span>{onboardingAnswers.householdSize}</span>

          <button
           onClick={() =>
  setOnboardingAnswers({
    ...onboardingAnswers,
    householdSize: onboardingAnswers.householdSize + 1
  })
}
          >
            +
          </button>
               </div>

        <button
          className="onboarding-continue"
          onClick={() => setOnboardingStep(2)}
        >
          Continue →
        </button>
      </div>
    </div>
  )
}
if (onboardingStep === 2) {
  return (
    <div>
      <h1>Welcome to Dinnerlyst 🌿</h1>
      <p>Let's make meal planning fit your household.</p>

      <div className="onboarding-card">
        <h2>How does your household eat?</h2>
        <p>Choose any that fit. You can change these later.</p>
        <div className="diet-options">
  <button
    className={
      onboardingAnswers.dietPreferences.includes("High Protein")
        ? "diet-option selected"
        : "diet-option"
    }
    onClick={() => {
      const current = onboardingAnswers.dietPreferences

      setOnboardingAnswers({
        ...onboardingAnswers,
        dietPreferences: current.includes("High Protein")
          ? current.filter((item) => item !== "High Protein")
          : [...current, "High Protein"]
      })
    }}
  >
    High Protein
  </button>
  <button
  className={
    onboardingAnswers.dietPreferences.includes("Anti-Inflammatory")
      ? "diet-option selected"
      : "diet-option"
  }
  onClick={() => {
    const current = onboardingAnswers.dietPreferences

    setOnboardingAnswers({
      ...onboardingAnswers,
      dietPreferences: current.includes("Anti-Inflammatory")
        ? current.filter((item) => item !== "Anti-Inflammatory")
        : [...current, "Anti-Inflammatory"]
    })
  }}
>
  Anti-Inflammatory
</button>
<button
  className={
    onboardingAnswers.dietPreferences.includes("Vegetarian")
      ? "diet-option selected"
      : "diet-option"
  }
  onClick={() => {
    const current = onboardingAnswers.dietPreferences

    setOnboardingAnswers({
      ...onboardingAnswers,
      dietPreferences: current.includes("Vegetarian")
        ? current.filter((item) => item !== "Vegetarian")
        : [...current, "Vegetarian"]
    })
  }}
>
  Vegetarian
</button>
<button
  className={
    onboardingAnswers.dietPreferences.includes("Vegan")
      ? "diet-option selected"
      : "diet-option"
  }
  onClick={() => {
    const current = onboardingAnswers.dietPreferences

    setOnboardingAnswers({
      ...onboardingAnswers,
      dietPreferences: current.includes("Vegan")
        ? current.filter((item) => item !== "Vegan")
        : [...current, "Vegan"]
    })
  }}
>
  Vegan
</button>
<button
  className={
    onboardingAnswers.dietPreferences.includes("Gluten-Free")
      ? "diet-option selected"
      : "diet-option"
  }
  onClick={() => {
    const current = onboardingAnswers.dietPreferences

    setOnboardingAnswers({
      ...onboardingAnswers,
      dietPreferences: current.includes("Gluten-Free")
        ? current.filter((item) => item !== "Gluten-Free")
        : [...current, "Gluten-Free"]
    })
  }}
>
  Gluten-Free
</button>
<button
  className={
    onboardingAnswers.dietPreferences.length === 0
      ? "diet-option selected"
      : "diet-option"
  }
  onClick={() => {
    setOnboardingAnswers({
      ...onboardingAnswers,
      dietPreferences: []
    })
  }}
>
  No Preference
</button>
</div>
<button
  className="onboarding-continue"
  onClick={() => setOnboardingStep(3)}
>
  Continue →
</button>
      </div>
    </div>
  )
}
if (onboardingStep === 3) {
  return (
    <div>
      <h1>Welcome to Dinnerlyst 🌿</h1>
      <p>Let's make meal planning fit your household.</p>

      <div className="onboarding-card">
        <h2>Anything we should avoid?</h2>
        <p>
          Choose your food restrictions and save any food dislikes below.
        </p>
        {renderRestrictionFields()}
<div className="onboarding-field">
  <label>Foods we don't like</label>
  <p>Saved for your reference. Dinnerlyst does not currently use these foods to filter meal suggestions.</p>
  <input
    type="text"
    placeholder="e.g. mushrooms, olives, seafood"
    value={onboardingAnswers.dislikedFoods}
    onChange={(e) =>
      setOnboardingAnswers({
        ...onboardingAnswers,
        dislikedFoods: e.target.value
      })
    }
  />
</div>
<button
  className="onboarding-continue"
  onClick={() => setOnboardingStep(4)}
>
  Continue →
</button>
      </div>
    </div>
  )
}
if (onboardingStep === 4) {
  return (
    <div>
      <h1>Welcome to Dinnerlyst 🌿</h1>
      <p>Let's make meal planning fit your household.</p>

      <div className="onboarding-card">
        <h2>What kind of cook are you?</h2>
        <p>Saved for reference. This does not currently change meal suggestions.</p>
        <div className="diet-options">
  <button
    className={
      onboardingAnswers.cookingStyle === "Quick & Easy"
        ? "diet-option selected"
        : "diet-option"
    }
    onClick={() =>
      setOnboardingAnswers({
        ...onboardingAnswers,
        cookingStyle: "Quick & Easy"
      })
    }
  >
    ⚡ Quick & Easy
  </button>
</div>
<button
  className={
    onboardingAnswers.cookingStyle === "Balanced"
      ? "diet-option selected"
      : "diet-option"
  }
  onClick={() =>
    setOnboardingAnswers({
      ...onboardingAnswers,
      cookingStyle: "Balanced"
    })
  }
>
  🍳 Balanced
</button>
<button
  className={
    onboardingAnswers.cookingStyle === "I Like to Cook"
      ? "diet-option selected"
      : "diet-option"
  }
  onClick={() =>
    setOnboardingAnswers({
      ...onboardingAnswers,
      cookingStyle: "I Like to Cook"
    })
  }
>
  👩‍🍳 I Like to Cook
</button>
      </div>
      <button
  className="onboarding-continue"
  onClick={() => setOnboardingStep(5)}
>
  Continue →
</button>
    </div>
  )
}
if (onboardingStep === 5) {
  return (
    <div>
      <h1>You're all set! 🌿</h1>
      <p>Dinnerlyst is ready to make meal planning a whole lot easier.</p>

      <div className="onboarding-card">
        <h2>Let's plan some dinners.</h2>
        <p>
          Your dietary preferences and selected food restrictions help filter meal suggestions.
        </p>
        <button
  className="onboarding-continue"
  disabled={preferencesSaving}
 onClick={async () => {
const owner = plannerOwner
const saved = await savePreferences(owner)

if (!saved || !ownsAccount(owner)) return

    setOnboardingStep(0)
  }}
>
  {preferencesSaving ? "Saving..." : "Start Planning →"}
</button>
{renderPreferenceSaveStatus()}
      </div>
    </div>
  )
}
  return (
    <div className={`app signed-in-app ${activeTab === "planner" ? "plan-page" : activeTab === "recipes" ? "library-page" : activeTab === "shopping" ? "shopping-page" : activeTab === "pantry" ? "pantry-page" : activeTab === "mix-it-up" ? "discovery-page" : ""}`}>
      {plannerCacheError && <p role="alert">{plannerCacheError}</p>}
      <header className="hero app-header">
        <div className="app-brand">
          <h1>Dinnerlyst</h1>
          <p>Weekly meal planning made simple.</p>
        </div>

        <div className="hero-stats">
          <p>{recipes.length} Recipes Saved </p>
          <p>Plan your week in seconds</p>
        </div>

        <div className="header-controls">
          <button className="small-button" aria-current={activeTab === "preferences" ? "page" : undefined} onClick={() => setActiveTab("preferences")}>
            ⚙️ Settings / Preferences
          </button>
          <button className="logout-button" onClick={logout}>
            Log Out
          </button>
        </div>
      <nav className="tab-nav" aria-label="Main navigation">
        <button aria-current={activeTab === "planner" ? "page" : undefined} onClick={() => setActiveTab("planner")}>
          🍽 Plan
        </button>
        <button aria-current={activeTab === "recipes" ? "page" : undefined} onClick={() => setActiveTab("recipes")}>
          📖 Recipes
        </button>
        <button className="add-recipe-tab" aria-current={activeTab === "add-recipe" ? "page" : undefined} onClick={() => setActiveTab("add-recipe")}>
          ➕ Add Recipe
        </button>
        <button aria-current={activeTab === "shopping" ? "page" : undefined} onClick={() => setActiveTab("shopping")}>
          🛒 Shop
        </button>
        <button aria-current={activeTab === "pantry" ? "page" : undefined} onClick={() => setActiveTab("pantry")}>
          🥫 Pantry
        </button>
      </nav>
      </header>


      <section ref={recipeBuilderRef} className="card recipe-builder-section" hidden={activeTab !== "add-recipe"}>
        <h2>{editingRecipeId ? "Edit Recipe" : "Add a Recipe"}</h2>
        <p className="recipe-builder-subtitle">Import a recipe link or add your own below.</p>

  <fieldset className="form recipe-form-modern" disabled={recipeSaving || importing} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>

  <div className="recipe-import-modern">
    <div>
      <h3>Import from URL</h3>
      <p>Have a recipe link? Start here.</p>
    </div>

    <label className="recipe-import-label" htmlFor="recipe-import-url">Recipe URL</label>
    <div className="recipe-import-row">
      <input
        id="recipe-import-url"
        type="url"
        placeholder="Paste recipe URL"
        value={recipeUrl}
        onChange={(e) => setRecipeUrl(e.target.value)}
      />

      <button
        type="button"
        className="secondary-button"
        onClick={importRecipeFromUrl}
      >
        {importing ? "Importing…" : "Import Recipe"}
      </button>
    </div>
  </div>

  <div className="recipe-manual-divider"><span>or add manually</span></div>

  <div className="recipe-manual-section" role="group" aria-labelledby="recipe-basics-heading">
  <h3 id="recipe-basics-heading">Recipe Basics</h3>
  <div className="recipe-form-row">
    <div className="recipe-field">
      <label htmlFor="recipe-name">Recipe name</label>
      <input
        id="recipe-name"
        type="text"
        placeholder="Recipe name"
        value={recipeName}
        onChange={(e) => setRecipeName(e.target.value)}
      />
    </div>

    <div className="recipe-field">
      <label htmlFor="recipe-photo">Recipe photo</label>
      <input
        id="recipe-photo"
        type="file"
        key={`${userId}:${accountGeneration}:${recipeFormGeneration}`}
        accept="image/*"
        onChange={(e) => setImageFile(e.target.files[0])}
      />
    </div>
  </div>

  <div className="category-section">
    <span className="field-label" id="recipe-categories-label">Categories</span>

    <div className="category-chips" role="group" aria-labelledby="recipe-categories-label">
      {[
        "Chicken",
        "Beef",
        "Pork",
        "Seafood",
        "Pasta",
        "Crockpot",
        "Vegetarian",
        "Soup",
      ].map((cat) => (
        <label
          key={cat}
          className={
            selectedCategories.includes(cat)
              ? "category-chip selected"
              : "category-chip"
          }
        >
          <input
            type="checkbox"
            checked={selectedCategories.includes(cat)}
            onChange={(e) => {
              if (e.target.checked) {
                setSelectedCategories([...selectedCategories, cat])
              } else {
                setSelectedCategories(
                  selectedCategories.filter((item) => item !== cat)
                )
              }
            }}
          />

          {cat}
        </label>
      ))}
    </div>
  </div>
   

  </div>

         <div className="recipe-details-fields">
  <div className="recipe-field ingredient-builder recipe-manual-section" role="group" aria-labelledby="recipe-ingredients-heading">
    <h3 id="recipe-ingredients-heading">Ingredients</h3>
    {ingredientRows.map((row, index) => (
      <div className="ingredient-row" key={index}>
        {["amount", "unit", "ingredient"].map((field) => (
          <label key={field}>
            {field === "ingredient" ? "Ingredient" : field === "amount" ? "Amount" : "Unit"}
            <input
              type="text"
              value={row[field]}
              placeholder={field === "amount" ? "e.g. 1/2" : field === "unit" ? "e.g. cup" : "Ingredient name"}
              onChange={(e) => setIngredientRows((current) => current.map((item, rowIndex) =>
                rowIndex === index ? { ...item, [field]: e.target.value } : item
              ))}
            />
          </label>
        ))}
        <button
          type="button"
          className="small-button"
          aria-label={`Remove ingredient ${index + 1}`}
          onClick={() => setIngredientRows((current) => {
            const remaining = current.filter((_, rowIndex) => rowIndex !== index)
            return remaining.length ? remaining : [emptyIngredientRow()]
          })}
        >Remove</button>
      </div>
    ))}
    <button type="button" className="small-button" onClick={() => setIngredientRows((current) => [...current, emptyIngredientRow()])}>
      + Add Ingredient
    </button>
  </div>

  <div className="recipe-field recipe-manual-section">
    <h3><label htmlFor="recipe-instructions">Instructions</label></h3>
    <textarea
      id="recipe-instructions"
      placeholder="Recipe instructions"
      value={instructions}
      onChange={(e) => setInstructions(e.target.value)}
      rows="6"
    />
  </div>
  <details className="recipe-dietary-details" key={recipeFormGeneration}>
    <summary>Dietary tags &amp; restrictions{dietTags.length > 0 && <span className="recipe-tag-count">{dietTags.length} selected</span>}</summary>
  <div className="recipe-field recipe-dietary-tags">
  <p className="helper-text">Lifestyle tags are optional for your recipes. Add matching tags for any selected dietary requirements or food restrictions so they can be included in meal plans.</p>
  <button
  type="button"
  className={dietTags.includes("High Protein") ? "diet-option selected" : "diet-option"}
  aria-pressed={dietTags.includes("High Protein")}
  onClick={() =>
    setDietTags(
      dietTags.includes("High Protein")
        ? dietTags.filter((tag) => tag !== "High Protein")
        : [...dietTags, "High Protein"]
    )
  }
>
  💪 High Protein
</button>
<button
  type="button"
  className={dietTags.includes("Anti-Inflammatory") ? "diet-option selected" : "diet-option"}
  aria-pressed={dietTags.includes("Anti-Inflammatory")}
  onClick={() =>
    setDietTags(
      dietTags.includes("Anti-Inflammatory")
        ? dietTags.filter((tag) => tag !== "Anti-Inflammatory")
        : [...dietTags, "Anti-Inflammatory"]
    )
  }
>
  🌿 Anti-Inflammatory
</button>
<button
  type="button"
  className={dietTags.includes("Vegetarian") ? "diet-option selected" : "diet-option"}
  aria-pressed={dietTags.includes("Vegetarian")}
  onClick={() =>
    setDietTags(
      dietTags.includes("Vegetarian")
        ? dietTags.filter((tag) => tag !== "Vegetarian")
        : [...dietTags, "Vegetarian"]
    )
  }
>
  🥕 Vegetarian
</button>
<button
  type="button"
  className={dietTags.includes("Vegan") ? "diet-option selected" : "diet-option"}
  aria-pressed={dietTags.includes("Vegan")}
  onClick={() =>
    setDietTags(
      dietTags.includes("Vegan")
        ? dietTags.filter((tag) => tag !== "Vegan")
        : [...dietTags, "Vegan"]
    )
  }
>
  🌱 Vegan
</button>
<button
  type="button"
  className={dietTags.includes("Gluten-Free") ? "diet-option selected" : "diet-option"}
  aria-pressed={dietTags.includes("Gluten-Free")}
  onClick={() =>
    setDietTags(
      dietTags.includes("Gluten-Free")
        ? dietTags.filter((tag) => tag !== "Gluten-Free")
        : [...dietTags, "Gluten-Free"]
    )
  }
>
  🌾 Gluten-Free
</button>

<button
  type="button"
  className={dietTags.includes("Dairy-Free") ? "diet-option selected" : "diet-option"}
  aria-pressed={dietTags.includes("Dairy-Free")}
  onClick={() =>
    setDietTags(
      dietTags.includes("Dairy-Free")
        ? dietTags.filter((tag) => tag !== "Dairy-Free")
        : [...dietTags, "Dairy-Free"]
    )
  }
>
  🥛 Dairy-Free
</button>

<button
  type="button"
  className={dietTags.includes("Low Carb") ? "diet-option selected" : "diet-option"}
  aria-pressed={dietTags.includes("Low Carb")}
  onClick={() =>
    setDietTags(
      dietTags.includes("Low Carb")
        ? dietTags.filter((tag) => tag !== "Low Carb")
        : [...dietTags, "Low Carb"]
    )
  }
>
  🥩 Low Carb
</button>

<button
  type="button"
  className={dietTags.includes("Keto") ? "diet-option selected" : "diet-option"}
  aria-pressed={dietTags.includes("Keto")}
  onClick={() =>
    setDietTags(
      dietTags.includes("Keto")
        ? dietTags.filter((tag) => tag !== "Keto")
        : [...dietTags, "Keto"]
    )
  }
>
  🥑 Keto
</button>

<button
  type="button"
  className={dietTags.includes("Mediterranean") ? "diet-option selected" : "diet-option"}
  aria-pressed={dietTags.includes("Mediterranean")}
  onClick={() =>
    setDietTags(
      dietTags.includes("Mediterranean")
        ? dietTags.filter((tag) => tag !== "Mediterranean")
        : [...dietTags, "Mediterranean"]
    )
  }
>
  🫒 Mediterranean
</button>
<button
  type="button"
  className={dietTags.includes("Peanut-Free") ? "diet-option selected" : "diet-option"}
  aria-pressed={dietTags.includes("Peanut-Free")}
  onClick={() =>
    setDietTags(
      dietTags.includes("Peanut-Free")
        ? dietTags.filter((tag) => tag !== "Peanut-Free")
        : [...dietTags, "Peanut-Free"]
    )
  }
>
  🥜 Peanut-Free
</button>

<button
  type="button"
  className={dietTags.includes("Tree Nut-Free") ? "diet-option selected" : "diet-option"}
  aria-pressed={dietTags.includes("Tree Nut-Free")}
  onClick={() =>
    setDietTags(
      dietTags.includes("Tree Nut-Free")
        ? dietTags.filter((tag) => tag !== "Tree Nut-Free")
        : [...dietTags, "Tree Nut-Free"]
    )
  }
>
  🌰 Tree Nut-Free
</button>

<button
  type="button"
  className={dietTags.includes("Shellfish-Free") ? "diet-option selected" : "diet-option"}
  aria-pressed={dietTags.includes("Shellfish-Free")}
  onClick={() =>
    setDietTags(
      dietTags.includes("Shellfish-Free")
        ? dietTags.filter((tag) => tag !== "Shellfish-Free")
        : [...dietTags, "Shellfish-Free"]
    )
  }
>
  🦐 Shellfish-Free
</button>

<button
  type="button"
  className={dietTags.includes("Egg-Free") ? "diet-option selected" : "diet-option"}
  aria-pressed={dietTags.includes("Egg-Free")}
  onClick={() =>
    setDietTags(
      dietTags.includes("Egg-Free")
        ? dietTags.filter((tag) => tag !== "Egg-Free")
        : [...dietTags, "Egg-Free"]
    )
  }
>
  🥚 Egg-Free
</button>

<button
  type="button"
  className={dietTags.includes("Soy-Free") ? "diet-option selected" : "diet-option"}
  aria-pressed={dietTags.includes("Soy-Free")}
  onClick={() =>
    setDietTags(
      dietTags.includes("Soy-Free")
        ? dietTags.filter((tag) => tag !== "Soy-Free")
        : [...dietTags, "Soy-Free"]
    )
  }
>
  🌱 Soy-Free
</button>
</div>
  </details>
</div>

<div className="recipe-form-actions">
<button
  className="primary-button recipe-save-button"
  onClick={addRecipe}
>
  {recipeSaving ? "Saving…" : editingRecipeId ? "Save Changes" : "Add Recipe"}
</button>
{editingRecipeId && (
  <button type="button" className="small-button" onClick={cancelRecipeEdit}>Cancel Edit</button>
)}
</div>
{recipeSaving && <p role="status">Saving your recipe…</p>}
{importing && <p role="status">Importing…</p>}
        </fieldset>
      </section>

      {activeTab === "planner" && (
      <section className="action-section plan-intro" aria-labelledby="planning-title">
        <div className="plan-intro-copy">
          <p className="plan-eyebrow">A little planning. A lovely week.</p>
          <h2 id="planning-title">Good food.<br />One less thing to think about.</h2>
          <p className="plan-intro-description">Make room for the meals you look forward to. Your dinners and shopping list start here.</p>
        <div className="dinner-count-control">
          <label htmlFor="dinner-count">How many dinners?</label>
          <select id="dinner-count" aria-describedby={preferredDinnerCount < weeklyMeals.length ? "dinner-count-help" : undefined} value={preferredDinnerCount} onChange={event => changeDinnerCount(event.target.value)}>
            {[1, 2, 3, 4, 5, 6, 7].map(count => <option key={count} value={count}>{count} {count === 1 ? "dinner" : "dinners"}</option>)}
          </select>
        </div>
        {preferredDinnerCount < weeklyMeals.length && (
          <p id="dinner-count-help" className="plan-intro-note" role="status">
            Your plan still contains {weeklyMeals.length} dinners. Remove specific dinner cards to reach {preferredDinnerCount}. No dinners have been removed.
          </p>
        )}
        <button className="generate-button" onClick={generateWeeklyMeals}>
          Generate My Meal Plan
        </button>
        <button className="mix-home-entry" type="button" onClick={() => setActiveTab("mix-it-up")}>Mix It Up — discover a dinner</button>
        <p className="plan-intro-note">Choose 1–7 dinners. No days to assign. Shopping list included.</p>
        </div>
        {Boolean(weeklyMeals.find(item => item.meal?.image_url)?.meal || recipes.find(recipe => recipe.image_url)) && (
          <div className="plan-intro-photo">
            <img src={(weeklyMeals.find(item => item.meal?.image_url)?.meal || recipes.find(recipe => recipe.image_url)).image_url}
              alt={(weeklyMeals.find(item => item.meal?.image_url)?.meal || recipes.find(recipe => recipe.image_url)).name} />
            <span>From your recipe collection</span>
          </div>
        )}
        {planFeedback && (
          <div className="plan-feedback" role="status">
            <p>{planFeedback}</p>
            <button type="button" className="small-button" onClick={() => setActiveTab("recipes")}>View Recipes</button>
            <button type="button" className="small-button" onClick={() => setActiveTab("preferences")}>Review Preferences</button>
          </div>
        )}
      </section>
      )}

     {recipeNotice && <p role="status">{recipeNotice}</p>}
     {recipeLoad === "loading" && <p role="status">Loading recipes…</p>}
     {recipeLoad === "error" && <div role="alert"><p>Could not load recipes. Your existing recipes have been kept.</p><button className="small-button" onClick={() => getRecipes()}>Retry loading recipes</button></div>}
     <main className={`grid recipes-grid ${activeTab === "planner" ? "plan-home" : ""}`}>
      {activeTab === "mix-it-up" && (
        <section className="discovery" aria-labelledby="discovery-title">
          <button className="small-button" type="button" onClick={() => setActiveTab("planner")}>Back to Plan</button>
          <p className="discovery-eyebrow">A little dinner inspiration</p>
          <h2 id="discovery-title">Mix It Up</h2>
          <p>One delicious idea at a time. Swipe left to pass, right to love — or use the buttons below.</p>
          <p className="discovery-note">Favorites are saved on this browser only. Loving a recipe never changes your dinner plan.</p>
          {favoritesError && <div role="alert"><p>Favorites could not be loaded or saved. Retry before loving recipes.</p><button type="button" onClick={retryFavorites}>Retry Favorites</button></div>}
          <p className="discovery-feedback" role="status" aria-live="polite">{discoveryFeedback}</p>
          {recipeLoad === "ready" && discoveryQueue !== null && (discoveryRecipe ? (
            <article className="discovery-card" key={discoveryRecipe.id} aria-label={`Discover ${discoveryRecipe.name}`}
              onTouchStart={startDiscoverySwipe} onTouchEnd={finishDiscoverySwipe}
              onTouchMove={event => { if (event.touches.length !== 1) discoveryGesture.current = null }}
              onTouchCancel={() => { discoveryGesture.current = null }}>
              <div className="discovery-photo">
                {discoveryRecipe.image_url ? <img src={discoveryRecipe.image_url} alt={discoveryRecipe.name} onError={event => { event.currentTarget.hidden = true }} /> : <span>Something delicious awaits</span>}
              </div>
              <div className="discovery-copy">
                <h3>{discoveryRecipe.name}</h3>
                <div className="discovery-actions">
                  <button type="button" onClick={() => discover("pass")}>Pass</button>
                  <button type="button" disabled={favoritesError} onClick={() => discover("love")}>{favoriteIds.includes(discoveryRecipe.id) ? "Love It — already saved" : "Love It"}</button>
                  <button type="button" onClick={() => setViewingRecipe(discoveryRecipe)}>View Recipe</button>
                  <button className="discovery-primary" type="button" disabled={weeklyMeals.length >= 7 || weeklyMeals.some(item => item.meal?.id === discoveryRecipe.id)} onClick={() => discover("add")}>Add to Plan</button>
                </div>
                {weeklyMeals.some(item => item.meal?.id === discoveryRecipe.id) ? <p>Already in your dinner plan.</p> : weeklyMeals.length >= 7 && <p>Your plan has seven dinners. Remove a dinner in Plan to make room.</p>}
              </div>
            </article>
          ) : <div className="discovery-empty" role="status">
            <h3>{eligibleDiscoveryRecipes.length ? "You’ve explored every dinner" : "No matching dinners right now"}</h3>
            <p>{eligibleDiscoveryRecipes.length ? "Your passed recipes haven’t been excluded. Start a fresh browse whenever you like." : "Add recipes or review your dietary preferences and restrictions."}</p>
            {eligibleDiscoveryRecipes.length > 0 && <button type="button" onClick={() => { setDiscoveryQueue(shuffledRecipeIds(eligibleDiscoveryRecipes)); setDiscoveryFeedback("") }}>Browse again</button>}
            <button type="button" onClick={() => { setLibraryCollection("favorites"); setActiveTab("recipes") }}>View Favorites</button>
          </div>)}
        </section>
      )}
      {activeTab === "recipes" && (
        <section className="card recipe-library" aria-labelledby="library-title">
          <header className="library-heading">
            <div>
              <p className="library-eyebrow">Good meals begin here</p>
              <h2 id="library-title">Your Recipe Library</h2>
              <p>A collection of favorites, fresh inspiration, and meals worth making again.</p>
            </div>
            <button type="button" className="library-add" onClick={() => setActiveTab("add-recipe")}>+ Add Recipe</button>
          </header>
          <div className="library-toolbar">
          <label className="library-search">Search by name
          <input
  type="text"
  placeholder="Search recipes..."
  value={searchTerm}
  onChange={(e) => setSearchTerm(e.target.value)}
/>
</label>
<label className="library-category">Category
<select
  value={selectedCategory}
  onChange={(e) => setSelectedCategory(e.target.value)}
>
<option value="All">All Categories</option>
<option value="Chicken">Chicken</option>
<option value="Beef">Beef</option>
<option value="Pork">Pork</option>
<option value="Seafood">Seafood</option>
<option value="Pasta">Pasta</option>
<option value="Crockpot">Crockpot</option>
<option value="Breakfast">Breakfast</option>
<option value="Vegetarian">Vegetarian</option>
<option value="Soup">Soup</option>
<option value="Dessert">Dessert</option>
</select>
</label>
<label className="library-category">Collection
<select aria-label="Recipe collection" value={libraryCollection} onChange={event => setLibraryCollection(event.target.value)}>
<option value="all">All Recipes</option><option value="favorites">Favorites</option>
</select></label>
<p className="library-count">{libraryRecipes.length} {libraryRecipes.length === 1 ? "recipe" : "recipes"} shown</p>
<p className="library-favorites-note">Favorites are saved on this browser only.</p>
{favoritesError && <div role="alert">Favorites are unavailable. <button type="button" onClick={retryFavorites}>Retry Favorites</button></div>}
</div>
          {recipeLoad === "ready" && recipes.length === 0 && <p className="empty">No recipes yet.</p>}
           
         {libraryRecipes.length === 0 ? (
    recipeLoad === "ready" && recipes.length > 0 && <p className="empty">
      {libraryCollection === "favorites" ? "No favorites match. Love recipes in Mix It Up, or adjust your search and category." : "No recipes found. Try another search or category."}
    </p>
  ) : (
    <div className="recipe-gallery">
  {libraryRecipes.map((recipe) => (
        <div className="recipe-card" key={recipe.id}>
         <div className="library-media">
         {recipe.image_url ? (
  <img
    src={recipe.image_url}
    alt={recipe.name}
    className="recipe-image"
  />
) : (
  <div className="recipe-image-placeholder">
    <span aria-hidden="true">🍽️</span>
    <p>Something delicious awaits</p>
  </div>
)}
          </div>
          <div className="library-card-content">
            <p className="library-source">{recipe.user_id === userId ? "Your recipe" : "Shared recipe"}</p>
            <h3 className="library-recipe-title">{recipe.name}</h3>
            <div className="library-categories">
  {(recipe.categories || []).map((cat) => (
    <span className="category-pill" key={cat}>
      {cat}
    </span>
  ))}
</div>
{recipe.diet_tags?.length > 0 && (
  <div className="library-diet-tags" aria-label="Dietary tags">
    {recipe.diet_tags.map(tag => <span key={tag}>{tag}</span>)}
  </div>
)}
{expandedRecipeId === recipe.id && (
  <div className="recipe-details">
    {ingredientReviewWarning(recipe) && <p role="status">{ingredientReviewWarning(recipe)}</p>}
    <div className="recipe-details-header"><h3>Ingredients</h3></div>
    <ul className="recipe-ingredients">
      {recipe.ingredients.map((ingredient, index) => <li key={index}>{ingredient}</li>)}
    </ul>
    <div className="recipe-details-header">
      <h3>Instructions</h3>
    </div>

   <div className="recipe-instructions">
  {recipe.instructions
    ? recipe.instructions
        .split(/\n\s*\n/)
        .filter((step) => step.trim())
        .map((step, index) => (
          <div className="instruction-step" key={index}>
            <span className="step-number">{index + 1}</span>
            <p>{step.trim()}</p>
          </div>
        ))
    : "No instructions saved."}
</div>
  </div>
)}
          </div>

          <div className="recipe-actions">
            {recipe.user_id === userId && (
              <button className="small-button" disabled={recipeSaving || importing} onClick={() => beginRecipeEdit(recipe)}>
                ✏️ Edit
              </button>
            )}
            <button
  className="small-button library-view-action"
  type="button"
  aria-expanded={expandedRecipeId === recipe.id}
  onClick={() =>
    setExpandedRecipeId(
      expandedRecipeId === recipe.id ? null : recipe.id
    )
  }
>
  {expandedRecipeId === recipe.id ? "Hide Recipe" : "View Recipe"}
</button>

            {recipe.user_id === userId && (
              <button className="delete-button" disabled={recipeSaving} onClick={() => deleteRecipe(recipe.id)}>
                Delete
              </button>
            )}
          </div>
        </div>
      ))
        }
</div>
  )}
        </section>
        )}
        

        {activeTab === "planner" && (
<section className="card weekly-menu" aria-labelledby="weekly-menu-title">
  <div ref={weeklyResultsRef} className="section-header">
  <p className="plan-eyebrow">Your table, your pace</p>
  <h2 id="weekly-menu-title">Your Dinner Plan</h2>
  <p>{weeklyMeals.length} {weeklyMeals.length === 1 ? "dinner" : "dinners"} planned</p>
</div>

          {weeklyMeals.length === 0 && <p className="empty">Generate a plan or add a dinner to get started.</p>}
          <div className="meal-grid">

          {weeklyMeals.map((item, index) => item.meal ? (
            <div
  className={`meal-card ${lockedDays.includes(item.day) ? "meal-card-locked" : ""}`}
  key={item.day}
  style={{
  transform:
    swipingDay === item.day
      ? `translateX(${Math.min(swipeOffsetX, 0)}px)`
      : "translateX(0px)",
      transition:
  swipingDay === item.day
    ? "none"
    : "transform 0.2s ease",
}}
  onTouchStart={(e) => handleTouchStart(e, item.day)}
  onTouchMove={handleTouchMove}
  onTouchEnd={(e) => handleTouchEnd(e, item.day)}
>
  <div className="meal-info">
    <span className="meal-day">Dinner {index + 1}</span>
   <div className="meal-media">
   {item.meal.image_url ? (
  <img
    src={item.meal.image_url}
    alt={item.meal.name}
    className="meal-image"
  />
) : (
  <div className="meal-image-placeholder">
    <span aria-hidden="true">🍽️</span>
  </div>
)}
   </div>
   <button
  className="meal-title-button"
  type="button"
  onClick={() => setViewingRecipe(item.meal)}
>
  {item.meal.name}
</button>
{item.meal.diet_tags?.length > 0 && (
  <div className="meal-diet-tags">
    {item.meal.diet_tags.map((tag) => (
      <span key={tag} className="meal-diet-tag">
        {tag}
      </span>
    ))}
  </div>
)}
  </div>

  <div className="meal-actions">
    <button className="small-button" onClick={() => regenerateMeal(item.day)}>
      🔄 Regenerate
    </button>

    <button
      className="small-button"
      onClick={() => toggleDayLock(item.day)}
    >
      {lockedDays.includes(item.day) ? "Unlock" : "Lock"}
    </button>
    <button className="small-button" type="button" aria-label={`Remove Dinner ${index + 1}`} onClick={() => removeDinner(item.day)}>Remove</button>
  </div>
</div>
          ) : (
  <div className="meal-card" key={item.day}>
    <div className="meal-info">
      <span className="meal-day">Dinner {index + 1}</span>
      <p>No matching meal found</p>
    </div>
    <div className="meal-actions">
      <button className="small-button" type="button" onClick={() => regenerateMeal(item.day)}>Regenerate</button>
      <button className="small-button" type="button" onClick={() => toggleDayLock(item.day)}>{lockedDays.includes(item.day) ? "Unlock" : "Lock"}</button>
      <button className="small-button" type="button" aria-label={`Remove Dinner ${index + 1}`} onClick={() => removeDinner(item.day)}>Remove</button>
    </div>
  </div>
))}
          </div>
<button className="small-button dinner-add-button" type="button" disabled={weeklyMeals.length >= 7} onClick={addDinner}>+ Add Dinner</button>
{swapOptions && (
  <div className="recipe-modal-overlay">
    <div className="recipe-modal">
      <button
        className="recipe-modal-close"
        type="button"
        onClick={() => setSwapOptions(null)}
      >
        ✕
      </button>

      <h2>Choose a new meal</h2>

     <div className="swap-options">
  {swapOptions.recipes.map((recipe) => (
    <button
      key={recipe.id}
      className="swap-option"
      type="button"
      onClick={() => {
        const updatedMeals = weeklyMeals.map((item) =>
          item.day === swapOptions.day
            ? { ...item, meal: recipe }
            : item
        )

        setWeeklyMeals(updatedMeals)
        createShoppingList(updatedMeals)
        setSwapOptions(null)
      }}
    >
      {recipe.image_url && (
        <img
          src={recipe.image_url}
          alt={recipe.name}
          className="swap-option-image"
        />
      )}

      <span>{recipe.name}</span>
    </button>
  ))}
</div>
    </div>
  </div>
)}
        </section>
        )}
        {activeTab === "planner" && (
          <section className="card plan-best-match" aria-label="Tonight's Best Match">
            <p className="plan-eyebrow">Make the most of what you have</p>
<div className="best-match-card">
  <p className="best-match-label">Tonight’s Best Match</p>

  <h3>
  {pantryMatches[0]?.name || "No suitable recommendation right now"}
</h3>

  <div className="progress-bar">
    <div
  className="progress-fill"
  style={{
    width: `${pantryMatches[0] ? (pantryMatches[0].missingIngredients.length === 0 ? 100 : Math.min(pantryMatches[0].matchPercentage, 99)) : 0}%`
  }}
></div>
  </div>

  <p className="progress-text">
  {pantryMatches[0]
    ? pantryMatches[0].missingIngredients.length === 0
      ? "🎉 100% Ready — You can make this!"
      : `${Math.min(pantryMatches[0].matchPercentage, 99)}% Ready`
    : "No match yet"}
</p>

  {pantryMatches[0]?.missingIngredients?.length > 0 && (
  <p className="missing-title">Only missing:</p>
)}

  {pantryMatches[0]?.missingIngredients?.length > 0 ? (
  <div>
    {pantryMatches[0].missingIngredients.map((ingredient) => (
      <p key={ingredient}>• {ingredient}</p>
    ))}
  </div>
) : (
  pantryMatches[0] ? (
  <p>✅ You have everything you need!</p>
) : (
  <p>No recipe currently matches your preferences, restrictions, weekly plan, and pantry ingredients.</p>
)
)}
  {pantryMatches[0]?.missingIngredients?.length > 0 && (
  <button
    className="cook-button"
    onClick={() => {
      const match = pantryMatches[0]
      const alreadyPresent = match.missingIngredients.every(ingredient =>
        shoppingContainsIngredient(shoppingList, ingredient)
      )
      addMissingToShoppingList(match.missingIngredients)
      setBestMatchFeedback({
        recipeId: match.id,
        ingredients: JSON.stringify(match.missingIngredients),
        message: alreadyPresent ? "✓ Already on Shopping List" : "✓ Added to Shopping List"
      })
    }}
  >
    🛒 Add Missing to Shopping List
  </button>
)}

{pantryMatches[0]?.missingIngredients?.length > 0 &&
  bestMatchFeedback?.recipeId === pantryMatches[0].id &&
  bestMatchFeedback.ingredients === JSON.stringify(pantryMatches[0].missingIngredients) && (
    <p role="status">{bestMatchFeedback.message}</p>
)}

{pantryMatches[0] && (
  <div className="recommendation-dinner-actions">
    <button className="cook-button" type="button" disabled={weeklyMeals.length >= 7} onClick={() => cookTonight(pantryMatches[0], "add")}>Add as Dinner</button>
    {weeklyMeals.length > 0 && <>
      <label htmlFor="recommendation-dinner">Or choose a dinner to replace</label>
      <select id="recommendation-dinner" value={recommendationTarget} onChange={event => setRecommendationTarget(event.target.value)}>
        <option value="">Choose a dinner</option>
        {weeklyMeals.map((item, index) => <option key={item.day} value={item.day} disabled={lockedDays.includes(item.day)}>Dinner {index + 1}{lockedDays.includes(item.day) ? " (locked)" : ""}</option>)}
      </select>
      <button className="cook-button" type="button" disabled={!recommendationTarget || lockedDays.includes(recommendationTarget)} onClick={() => cookTonight(pantryMatches[0], recommendationTarget)}>Replace Selected Dinner</button>
    </>}
  </div>
)}
</div>

          </section>
        )}
        {activeTab === "planner" && (
  <section className="card shopping-progress-card">
    <p className="plan-eyebrow">A little closer to dinner</p>
    <h2>Shopping Progress</h2>
    {renderCheckedStatus()}

    <p>
      {checkedShoppingCount} of{" "}
      {currentShoppingItems.length} items checked
    </p>

    <div className="progress-track">
      <div
        className="progress-fill"
        style={{
          width: `${
            currentShoppingItems.length > 0
              ? (checkedShoppingCount /
                  currentShoppingItems.length) *
                100
              : 0
          }%`,
        }}
      />
    </div>

    <button
      className="small-button"
      onClick={() => setActiveTab("shopping")}
    >
      View Shopping List
    </button>
  </section>
)}
        
        {activeTab === "shopping" && (
        <section className="card shopping-view" aria-labelledby="shopping-title">
          <header className="shopping-heading">
            <p className="shopping-eyebrow">A little preparation. Easier evenings.</p>
            <h2 id="shopping-title">Shopping List</h2>
            <p>Your groceries, gathered from your meal plan. Ingredients already in your pantry stay off the list.</p>
          </header>
          <div className="shopping-summary" aria-label="Shopping progress">
            {shoppingReady ? (
              <>
                <p className="shopping-progress-count">{checkedShoppingCount}<span> of </span>{currentShoppingItems.length}<span> items checked</span></p>
                {currentShoppingItems.length > 0 && (
                  <div className="shopping-progress-track" role="progressbar" aria-label="Groceries checked"
                    aria-valuemin={0} aria-valuemax={currentShoppingItems.length} aria-valuenow={checkedShoppingCount}>
                    <div style={{ width: `${checkedShoppingCount / currentShoppingItems.length * 100}%` }} />
                  </div>
                )}
              </>
            ) : <p role="status">Progress is unavailable until list data is ready.</p>}
            {renderCheckedStatus()}
            {(recipeLoad === "loading" || pantryLoad === "loading") && <p role="status">Updating your grocery requirements…</p>}
            {pantryLoad === "error" && <div role="alert">
              <p>Pantry information could not load. This list may include ingredients you already have.</p>
              <button type="button" className="small-button" onClick={() => loadPantryItems()}>Retry pantry</button>
            </div>}
          </div>
          {shoppingReady && weeklyMeals.length === 0 && (
            <div className="shopping-state" role="status">
              <h3>No dinner plan yet</h3>
              <p>{currentShoppingItems.length > 0 ? "You can shop these added items now, or plan meals to build the rest of your list." : "Plan your meals to bring your grocery list together."}</p>
              <button type="button" className="small-button" onClick={() => setActiveTab("planner")}>Go to Plan</button>
            </div>
          )}
          {shoppingReady && weeklyMeals.length > 0 && plannedMealCount < weeklyMeals.length && (
            <p className="shopping-state" role="status">Your plan has {plannedMealCount} of {weeklyMeals.length} dinners filled. This list covers filled dinners and any added items.</p>
          )}
          {shoppingReady && shoppingReviewItems.length === 0 && currentShoppingItems.length > 0 && checkedShoppingCount === currentShoppingItems.length && (
            <p className="shopping-state shopping-complete" role="status">All set — every visible grocery item is checked.</p>
          )}
          {shoppingReady && weeklyMeals.length > 0 && currentShoppingItems.length === 0 && (
            <div className="shopping-state" role="status"><h3>{shoppingReviewItems.length ? "Review ingredients before shopping" : "No visible grocery requirements"}</h3>
              <p>{shoppingReviewItems.length ? "Some requirements could not be interpreted safely. Check the original recipes; this shopping list may be incomplete." : "There are no items to shop for in the current list. Pantry-covered and removed items are not shown."}</p>
            </div>
          )}
          {shoppingHasRemoved && (
            <div className="shopping-restore"><p>Some items have been removed from this list.</p>
              <button type="button" className="small-button" onClick={restoreShoppingEntries}>Restore removed items</button>
            </div>
          )}
          {shoppingReviewItems.length > 0 && currentShoppingItems.length > 0 && <p className="shopping-state" role="status">This shopping list may be incomplete. Review the ingredient entries below before shopping.</p>}
          {shoppingReviewItems.length > 0 && <details className="shopping-review">
            <summary>{shoppingReviewItems.length} ingredient {shoppingReviewItems.length === 1 ? "entry needs" : "entries need"} review</summary>
            <p>These entries were kept exactly as written and are not included in grocery totals. Check the original recipe before shopping.</p>
            <ul>{shoppingReviewItems.map(item => <li key={item.key}>{item.sourceRecipe ? `${item.sourceRecipe}: ` : ""}{item.label}{isShoppingItemChecked(item, checkedShoppingItems) ? " (previously checked)" : ""} — {item.reviewReason || "The original entry could not be interpreted safely."}</li>)}</ul>
          </details>}
          <div className="shopping-groups">
          {shoppingDisplayGroups(shoppingList).map(([category, entries]) => {
  const items = entries.filter(isShoppingItemVisible)
  return (
  items.length > 0 && (
    <section className="shopping-group" key={category} aria-label={category === "Meat" ? "Meat & Seafood" : category === "Dairy" ? "Dairy & Eggs" : category}>
      <header className="shopping-group-heading"><h3>{category === "Meat" ? "Meat & Seafood" : category === "Dairy" ? "Dairy & Eggs" : category}</h3><span>{items.length} {items.length === 1 ? "item" : "items"}</span></header>

      {items.map((ingredient) => (
        <div className="shopping-item" key={shoppingRemovalKey(ingredient)}>
         <label className="shopping-check-label">
  <input
  type="checkbox"
  checked={isShoppingItemChecked(ingredient, checkedShoppingItems)}
  disabled={checkedLoad !== "ready" || checkedPending.includes(asShoppingItem(ingredient).key) || checkedReconcile.current}
  onChange={(e) => changeShoppingCheck(ingredient, e.target.checked)}
/>
  <span className="shopping-item-label">{shoppingDisplayLabel(ingredient)}</span>
  </label>
  <button type="button" className="shopping-remove" title="Remove item"
    aria-label={`Remove ${shoppingDisplayLabel(ingredient)} from shopping list`}
    onClick={() => removeShoppingEntry(ingredient)}>
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true" focusable="false">
      <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7" />
    </svg>
  </button>
        </div>
      ))}
    </section>
  )
)})}
          </div>
        </section>
        )}
        {activeTab === "pantry" && (
  <section className="card pantry-view" aria-labelledby="pantry-title">
    <div className="pantry-intro">
      <p className="pantry-eyebrow">A well-stocked start</p>
      <h2 id="pantry-title">Your Pantry</h2>
      <p>Keep your kitchen essentials close and discover meals you’re ready to make.</p>
      <p className="pantry-guidance">Pantry tracks what you have, not how much. Items in your pantry may be excluded from your shopping list, so check quantities before shopping.</p>
    </div>
    {pantryLoad === "loading" && <p role="status">Loading Pantry…</p>}
    {pantryLoad === "error" && <div role="alert"><p>Could not load your Pantry.</p><button className="small-button" onClick={() => loadPantryItems()}>Retry Pantry</button></div>}
    {pantryError && <p role="alert">{pantryError}</p>}
    {pantryPending && <p role="status">Saving Pantry…</p>}
    <form className="pantry-add" onSubmit={(e) => {
      e.preventDefault()
      return changePantryItem(pantrySearch.trim(), false, true)
    }}>
      <label htmlFor="pantry-ingredient">Add Ingredient</label>
      <p id="pantry-add-help">Enter an ingredient to add. Typing also narrows Quick Add suggestions below.</p>
      <div className="pantry-add-row">
    <input
  type="text"
  placeholder="e.g. Rice or olive oil"
  value={pantrySearch}
  onChange={(e) => setPantrySearch(e.target.value)}
  id="pantry-ingredient"
  aria-describedby="pantry-add-help"
/>
        <button type="submit" disabled={pantryLoad !== "ready" || pantryPending} className="pantry-add-button">Add</button>
      </div>
    </form>
    <div className="pantry-section">
      <header className="pantry-section-heading"><h3>On your shelves</h3>{pantryLoad === "ready" && <span>{pantryItems.length} {pantryItems.length === 1 ? "ingredient" : "ingredients"}</span>}</header>
      <div className="pantry-chip-group">
{pantryItems.length === 0 ? (
  pantryLoad === "ready" && <p className="pantry-empty">Your pantry is empty. Add an ingredient above or choose a pantry staple below.</p>
) : (
  pantryItems.map((item) => (
  <span key={item} className="pantry-chip">
    <span>{item}</span>
    <button
      type="button"
      className="pantry-remove"
      aria-label={`Remove ${item}`}
      disabled={pantryLoad !== "ready" || pantryPending}
      onClick={() => changePantryItem(item, true)}
    >
      ✕
    </button>
  </span>
))
)}
      </div>
    </div>
    <div className="pantry-section">
      <h3>Quick Add</h3>
      <p className="pantry-section-description">Everyday staples, one tap away.</p>
      <div className="pantry-chip-group">
{[
  "Chicken",
  "Rice",
  "Eggs",
  "Cheese",
  "Milk",
  "Butter",
  "Pasta",
  "Tortillas",
  "Onion",
  "Tomato",
].filter((item) =>
  item.toLowerCase().includes(pantrySearch.toLowerCase())
).map((item) => (
  <button
    key={item}
    type="button"
    className="pantry-staple"
    disabled={pantryItems.includes(item) || pantryLoad !== "ready" || pantryPending}
    onClick={() => changePantryItem(item, false, true)}
  >
    {item}{pantryItems.includes(item) && <span className="pantry-added">✓ Added</span>}
  </button>
))}
      </div>
    </div>
    <div className="pantry-section pantry-meals">
      <h3>Meals You're Close to Making</h3>
      {pantryLoad === "loading" || recipeLoad === "loading" ? <p role="status">Finding meals from your pantry…</p> :
       pantryLoad === "error" ? <p className="pantry-empty">Meal suggestions are unavailable until your pantry loads.</p> :
       recipeLoad === "error" ? <div role="alert"><p>Meal suggestions are unavailable because recipes could not load.</p><button type="button" className="small-button" onClick={() => getRecipes()}>Retry recipes</button></div> : pantryViewMatches.length === 0 && (
        <p className="pantry-empty">{pantryItems.length === 0 ? "Add pantry ingredients to discover meals you’re close to making." : "No matching recipes yet. Meals appear here when you have at least half their ingredients."}</p>
      )}
<div className="pantry-recipe-grid">
{pantryLoad === "ready" && recipeLoad === "ready" && pantryViewMatches
  .map((recipe) => (
    <div
  key={recipe.id}
  className="pantry-match-card"
  onClick={() => setViewingRecipe(recipe)}
>
      <div className="pantry-recipe-media">{recipe.image_url ? <img src={recipe.image_url} alt={recipe.name} loading="lazy" /> : <div className="pantry-photo-placeholder"><span aria-hidden="true">🍽️</span><p>Something delicious awaits</p></div>}</div>
      <div className="pantry-recipe-content">
      <h4>{recipe.name}</h4>
      <button type="button" className="pantry-view-recipe" onClick={(event) => { event.stopPropagation(); setViewingRecipe(recipe) }}>View Recipe</button>
      <p>
  ✅ {recipe.matchedCount} of {recipe.totalCount} ingredients available
</p>

{recipe.missingIngredients.length > 0 && (
  <>
    <small><strong>Missing:</strong></small>

    <ul>
      {recipe.missingIngredients.map((ingredient) => (
        <li key={ingredient}>{ingredient}</li>
      ))}
    </ul>
  </>
)}
{recipe.missingIngredients.length > 0 && (
  <button
    className="cook-button"
    onClick={(event) => {
      event.stopPropagation()
      const alreadyPresent = recipe.missingIngredients.every(ingredient =>
        shoppingContainsIngredient(shoppingList, ingredient)
      )
      addMissingToShoppingList(recipe.missingIngredients)
      setPantryAddFeedback(previous => ({
        ...previous,
        [recipe.id]: {
          ingredients: JSON.stringify(recipe.missingIngredients),
          message: alreadyPresent ? "✓ Already on Shopping List" : "✓ Added to Shopping List"
        }
      }))
    }}
  >
    🛒 Add Missing to Shopping List
  </button>
)}
{recipe.missingIngredients.length > 0 &&
  pantryAddFeedback[recipe.id]?.ingredients === JSON.stringify(recipe.missingIngredients) && (
    <p role="status">{pantryAddFeedback[recipe.id].message}</p>
)}
      </div>
    </div>
  ))}
      </div>
    </div>
  </section>
)}
{activeTab === "preferences" && (
  <section className="card">
    <h2>⚙️ Preferences</h2>
 <div>
  <p>Household size</p>
  <p>Saved for reference. Recipe and shopping-list quantities are not currently adjusted for household size.</p>

  <div className="household-counter">
    <button
      onClick={() =>
        setOnboardingAnswers({
          ...onboardingAnswers,
          householdSize: Math.max(1, onboardingAnswers.householdSize - 1)
        })
      }
    >
      −
    </button>

    <span>{onboardingAnswers.householdSize}</span>

    <button
      onClick={() =>
        setOnboardingAnswers({
          ...onboardingAnswers,
          householdSize: onboardingAnswers.householdSize + 1
        })
      }
    >
      +
    </button>
  </div>
</div>
<div>
  <p>Diet preferences</p>
  <button
  className={
    onboardingAnswers.dietPreferences.includes("High Protein")
      ? "diet-option selected"
      : "diet-option"
  }
  onClick={() => {
  const current = onboardingAnswers.dietPreferences

  setOnboardingAnswers({
    ...onboardingAnswers,
    dietPreferences: current.includes("High Protein")
      ? current.filter((item) => item !== "High Protein")
      : [...current, "High Protein"]
  })
}}
>
  High Protein
</button>
<button
  className={
    onboardingAnswers.dietPreferences.includes("Anti-Inflammatory")
      ? "diet-option selected"
      : "diet-option"
  }
  onClick={() => {
  const current = onboardingAnswers.dietPreferences

  setOnboardingAnswers({
    ...onboardingAnswers,
    dietPreferences: current.includes("Anti-Inflammatory")
      ? current.filter((item) => item !== "Anti-Inflammatory")
      : [...current, "Anti-Inflammatory"]
  })
}}
>
  Anti-Inflammatory
</button>
<button
  className={
    onboardingAnswers.dietPreferences.includes("Vegetarian")
      ? "diet-option selected"
      : "diet-option"
  }
  onClick={() => {
  const current = onboardingAnswers.dietPreferences

  setOnboardingAnswers({
    ...onboardingAnswers,
    dietPreferences: current.includes("Vegetarian")
      ? current.filter((item) => item !== "Vegetarian")
      : [...current, "Vegetarian"]
  })
}}
>
  Vegetarian
</button>
<button
  className={
    onboardingAnswers.dietPreferences.includes("Vegan")
      ? "diet-option selected"
      : "diet-option"
  }
  onClick={() => {
  const current = onboardingAnswers.dietPreferences

  setOnboardingAnswers({
    ...onboardingAnswers,
    dietPreferences: current.includes("Vegan")
      ? current.filter((item) => item !== "Vegan")
      : [...current, "Vegan"]
  })
}}
>
  Vegan
</button>
<button
  className={
    onboardingAnswers.dietPreferences.includes("Gluten-Free")
      ? "diet-option selected"
      : "diet-option"
  }
  onClick={() => {
  const current = onboardingAnswers.dietPreferences

  setOnboardingAnswers({
    ...onboardingAnswers,
    dietPreferences: current.includes("Gluten-Free")
      ? current.filter((item) => item !== "Gluten-Free")
      : [...current, "Gluten-Free"]
  })
}}
>
  Gluten-Free
</button>
<button
  className={
    onboardingAnswers.dietPreferences.length === 0
      ? "diet-option selected"
      : "diet-option"
  }
  onClick={() => {
  setOnboardingAnswers({
    ...onboardingAnswers,
    dietPreferences: []
  })
}}
>
  No Preference
</button>
</div>
{renderRestrictionFields()}
<div className="onboarding-field">
  <label>Foods we don't like</label>
  <p>Saved for your reference. Dinnerlyst does not currently use these foods to filter meal suggestions.</p>
  <input
    type="text"
    placeholder="e.g. mushrooms, olives, seafood"
    value={onboardingAnswers.dislikedFoods}
    onChange={(e) => {
  setOnboardingAnswers({
    ...onboardingAnswers,
    dislikedFoods: e.target.value
  })
}}
  />
</div>
<div>
  <p>Cooking style</p>
  <p>Saved for reference. This does not currently change meal suggestions.</p>
  <button
  className={
    onboardingAnswers.cookingStyle === "Quick & Easy"
      ? "diet-option selected"
      : "diet-option"
  }
  onClick={() =>
  setOnboardingAnswers({
    ...onboardingAnswers,
    cookingStyle: "Quick & Easy"
  })
}
>
  ⚡ Quick & Easy
</button>
<button
  className={
    onboardingAnswers.cookingStyle === "Balanced"
      ? "diet-option selected"
      : "diet-option"
  }
  onClick={() =>
  setOnboardingAnswers({
    ...onboardingAnswers,
    cookingStyle: "Balanced"
  })
}
>
  ⚖️ Balanced
</button>
<button
  className={
    onboardingAnswers.cookingStyle === "I Like to Cook"
      ? "diet-option selected"
      : "diet-option"
  }
  onClick={() =>
  setOnboardingAnswers({
    ...onboardingAnswers,
    cookingStyle: "I Like to Cook"
  })
}
>
  👩‍🍳 I Like to Cook
</button>
</div>
<button
  className="onboarding-continue"
  onClick={updatePreferences}
  disabled={preferencesSaving}
>
  {preferencesSaving ? "Saving..." : "Save Preferences"}
</button>
{renderPreferenceSaveStatus()}
  </section>
)}
      </main>
          {viewingRecipe && (
  <div className="recipe-modal-overlay recipe-detail-overlay">
    <div className="recipe-modal">
  <button
    className="recipe-modal-close"
    type="button"
    onClick={() => setViewingRecipe(null)}
  >
    ✕
  </button>

  {viewingRecipe.image_url && (
    <img
      src={viewingRecipe.image_url}
      alt={viewingRecipe.name}
      className="recipe-modal-image"
    />
  )}

  <h2>{viewingRecipe.name}</h2>
  {ingredientReviewWarning(viewingRecipe) && <p role="status">{ingredientReviewWarning(viewingRecipe)}</p>}

  <h3>Ingredients</h3>

  <ul className="recipe-ingredients">
    {viewingRecipe.ingredients.map((ingredient, index) => (
      <li key={index}>{ingredient}</li>
    ))}
  </ul>

  <h3>Instructions</h3>

  <div className="recipe-instructions">
    {viewingRecipe.instructions
      ? viewingRecipe.instructions
          .split(/\n\s*\n/)
          .filter((step) => step.trim())
          .map((step, index) => (
            <div className="instruction-step" key={index}>
              <span className="step-number">{index + 1}</span>
              <p>{step.trim()}</p>
            </div>
          ))
      : "No instructions saved."}
  </div>
</div>
  </div>
)}
    </div>
  )
}

export default App
