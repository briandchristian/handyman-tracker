/**
 * Notes on an installation project. Editing one note leaves the others in place.
 */
import { format } from 'date-fns';
import SectionToggle from './SectionToggle';

export default function ProjectNotes({
  notes,
  editingNoteId,
  editNoteText,
  onEditNoteText,
  onSaveNote,
  onCancelEdit,
  onStartEdit,
  onDeleteNote,
  newNote,
  onNewNote,
  onAddNote,
}) {
  const list = Array.isArray(notes) ? notes : [];
  return (
    <SectionToggle title="Notes" className="mt-6">
      {list.length > 0 ? (
        <ul className="space-y-2 mb-4">
          {list.map((note, i) => (
            <li key={note._id ? String(note._id) : `note-${i}`} className="text-black border-l-4 border-blue-400 pl-3 py-1">
              {editingNoteId === String(note._id) ? (
                <div className="space-y-2">
                  <textarea
                    aria-label="Edit note text"
                    rows={3}
                    value={editNoteText}
                    onChange={(e) => onEditNoteText(e.target.value)}
                    className="w-full p-2 border border-gray-300 rounded bg-gray-100 text-black"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => onSaveNote(String(note._id))}
                      className="bg-blue-500 text-white px-3 py-1 rounded hover:bg-blue-600"
                    >
                      Save Note
                    </button>
                    <button
                      type="button"
                      onClick={onCancelEdit}
                      className="bg-gray-200 text-black px-3 py-1 rounded hover:bg-gray-300"
                    >
                      Cancel Edit
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <p className="whitespace-pre-wrap">{note.text}</p>
                  <div className="flex flex-wrap gap-2 mt-2">
                    <button
                      type="button"
                      onClick={() => onStartEdit(note)}
                      className="bg-yellow-500 text-white px-3 py-1 rounded hover:bg-yellow-600 text-sm"
                    >
                      Edit Note
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteNote(String(note._id))}
                      className="bg-red-500 text-white px-3 py-1 rounded hover:bg-red-600 text-sm"
                    >
                      Delete Note
                    </button>
                  </div>
                  {note.addedAt && (
                    <p className="text-sm text-gray-500 mt-1">{format(new Date(note.addedAt), 'PPp')}</p>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-gray-600 mb-4">No notes yet.</p>
      )}
      <div className="flex gap-2 flex-wrap">
        <textarea
          placeholder="Add a note..."
          value={newNote}
          onChange={(e) => onNewNote(e.target.value)}
          rows={2}
          className="p-2 border border-gray-300 rounded bg-gray-100 text-black flex-1 min-w-[200px]"
        />
        <button
          onClick={onAddNote}
          className="bg-blue-500 text-white px-4 py-2 rounded hover:bg-blue-600 font-medium self-end"
        >
          Add Note
        </button>
      </div>
    </SectionToggle>
  );
}
