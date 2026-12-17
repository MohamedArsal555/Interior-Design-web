import { useState } from 'react'
import { Upload } from 'lucide-react'
import { categories, ErrorNote, furnitureCategories, Modal, styles } from './UI.jsx'
import { api, saveWithChairModels } from '../services/api.js'
import { footprints } from '../services/room.js'

export const fieldsets = {
  designs: [['title', 'Title'], ['category', 'Room category', categories], ['style', 'Style', styles],
    ['description', 'Description', 'textarea'], ['image', 'Image URL']],
  furniture: [['title', 'Title'], ['category', 'Category', furnitureCategories], ['price', 'Price (INR)', 'number'],
    ['model', '3D furniture type', Object.keys(footprints)], ['description', 'Description', 'textarea'], ['image', 'Image URL']],
  designers: [['name', 'Name'], ['specialty', 'Specialty'], ['bio', 'Biography', 'textarea'],
    ['image', 'Image URL'], ['active', 'Available for new bookings', 'checkbox']],
}

export default function CatalogForm({ group, item, onClose, onSaved }) {
  const [image, setImage] = useState(item?.image || '')
  const [busy, setBusy] = useState(false)
  const [file, setFile] = useState(null)
  const [error, setError] = useState('')

  async function save(event) {
    event.preventDefault()
    const form = event.currentTarget
    const data = Object.fromEntries(new FormData(form))
    delete data.upload
    if (group === 'furniture') data.price = Number(data.price)
    if (group === 'designers') data.active = form.elements.active.checked
    setBusy(true)
    setError('')
    try {
      if (file) {
        const upload = new FormData()
        upload.append('file', file)
        const result = await api('/admin/images', { method: 'POST', data: upload })
        data.image = result.image
        setImage(result.image)
        setFile(null)
        form.elements.upload.value = ''
      }
      const path = '/admin/' + group + (item ? '/' + item.id : '')
      const method = item ? 'PUT' : 'POST'
      if (group === 'furniture') await saveWithChairModels(path, method, data)
      else await api(path, { method, data })
      onSaved()
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(false)
    }
  }
  const title = group === 'designers' ? (item ? 'Edit designer profile' : 'Add designer') : (item ? 'Edit entry' : 'Add entry')
  return <Modal title={title} onClose={() => !busy && onClose()}>
    <form className="stack" onSubmit={save}>
      {fieldsets[group].map(([key, label, type]) => {
        if (type === 'checkbox') return <label className="check-field" key={key}>
          <input type="checkbox" name={key} defaultChecked={item?.[key] ?? true} />{label}</label>
        return <label key={key}>{label}
          {Array.isArray(type) ? <select name={key} defaultValue={item?.[key] ?? type[0]}>
            {type.map(value => <option key={value} value={value}>{value === 'rolling_chair' ? 'Rolling chair' : value}</option>)}</select> :
            type === 'textarea' ? <textarea name={key} rows={3} required minLength={3} maxLength={3000} defaultValue={item?.[key]} /> :
              key === 'image' ? <input name={key} value={image} onChange={event => setImage(event.target.value)}
                maxLength={1000} placeholder="https://… or a local image path" /> :
                <input name={key} type={type || 'text'} required defaultValue={item?.[key]}
                  min={type === 'number' ? 0 : undefined} max={type === 'number' ? 10000000 : undefined}
                  minLength={type === 'number' ? undefined : 2} maxLength={key === 'name' ? 100 : 120} />}
        </label>
      })}
      <label><span className="inline-label"><Upload size={15} /> Upload image</span>
        <input type="file" name="upload" accept="image/jpeg,image/png,image/webp" onChange={event => setFile(event.target.files[0] ?? null)} />
      </label>
      <ErrorNote message={error} />
      <button type="submit" className="button dark" disabled={busy}>{busy ? 'Saving…' : group === 'designers' ? 'Save designer' : 'Save entry'}</button>
    </form>
  </Modal>
}
