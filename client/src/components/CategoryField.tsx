import { useState } from 'react'

interface CategoryFieldProps {
  value: string
  onChange: (value: string) => void
  categories: string[]
  id?: string
}

export function CategoryField({ value, onChange, categories, id = 'category' }: CategoryFieldProps) {
  const isKnown = categories.some((c) => c.toLowerCase() === value.toLowerCase())
  const [customMode, setCustomMode] = useState(Boolean(value) && !isKnown)

  const handleSelectChange = (selected: string) => {
    if (selected === '__custom__') {
      setCustomMode(true)
      onChange('')
    } else {
      setCustomMode(false)
      onChange(selected)
    }
  }

  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-sm font-medium text-stone-700 dark:text-stone-300">
        Category
      </label>
      {!customMode ? (
        <select
          id={id}
          value={
            isKnown
              ? categories.find((c) => c.toLowerCase() === value.toLowerCase()) || 'Other'
              : '__custom__'
          }
          onChange={(e) => handleSelectChange(e.target.value)}
          className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 shadow-2xs focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
        >
          {categories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
          <option value="__custom__">+ Custom category…</option>
        </select>
      ) : (
        <div className="flex gap-2">
          <input
            id={id}
            type="text"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder="e.g. Subscriptions, Gifts"
            maxLength={60}
            className="flex-1 rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 shadow-2xs focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
          />
          <button
            type="button"
            onClick={() => {
              setCustomMode(false)
              if (!value.trim()) onChange('Other')
            }}
            className="rounded-xl border border-stone-300 bg-stone-50 px-3 text-xs font-medium text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200 dark:hover:bg-stone-700"
          >
            Presets
          </button>
        </div>
      )}
    </div>
  )
}
