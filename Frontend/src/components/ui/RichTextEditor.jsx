import { useMemo } from 'react'
import ReactQuill from 'react-quill-new'
import 'react-quill-new/dist/quill.snow.css'

const TOOLBAR = [
  [{ header: [1, 2, 3, false] }],
  ['bold', 'italic', 'underline', 'strike'],
  [{ list: 'ordered' }, { list: 'bullet' }],
  [{ indent: '-1' }, { indent: '+1' }],
  ['link'],
  [{ align: [] }],
  ['clean'],
]

export default function RichTextEditor({
  value = '',
  onChange,
  placeholder = 'Write here…',
  disabled = false,
  className = '',
}) {
  const modules = useMemo(
    () => ({
      toolbar: disabled ? false : TOOLBAR,
      clipboard: { matchVisual: false },
    }),
    [disabled]
  )

  return (
    <div className={`rich-text-editor rounded-lg border border-border overflow-hidden bg-white ${disabled ? 'opacity-70' : ''} ${className}`}>
      <ReactQuill
        theme="snow"
        value={value || ''}
        onChange={(html) => onChange?.(html)}
        modules={modules}
        placeholder={placeholder}
        readOnly={disabled}
      />
    </div>
  )
}
