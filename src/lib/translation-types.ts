import type english from '../locales/en.json'

/** Stable message IDs. English wording is a value, never a lookup key. */
export type TranslationKey = Exclude<keyof typeof english, '_meta'>
