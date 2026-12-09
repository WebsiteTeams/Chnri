import { Circle, HelpCircle, Hand, List, MousePointer2, PenTool, Spline, Square, Trash2 } from 'lucide-react';

export const TOOLS = [
  { mode: 'select', label: 'Select', icon: MousePointer2, shortcut: 'V', tip: 'Click a shape to see or edit its details' },
  { mode: 'draw', label: 'Draw polygon', icon: PenTool, shortcut: 'D', tip: 'Click each corner; Enter finishes, Esc cancels' },
  { mode: 'rect', label: 'Draw rectangle', icon: Square, shortcut: 'R', tip: 'Drag from one corner to the opposite corner' },
  { mode: 'circle', label: 'Draw circle', icon: Circle, shortcut: 'C', tip: 'Drag from the centre out to the edge' },
  { mode: 'edit', label: 'Edit polygon', icon: Spline, shortcut: 'E', tip: 'Drag corners; + adds one; double-click removes one' },
  { mode: 'delete', label: 'Delete polygon', icon: Trash2, shortcut: 'X', tip: 'Click a shape to delete it (you are asked first)' },
  { mode: 'pan', label: 'Pan', icon: Hand, shortcut: 'H', tip: 'Drag to move the image without selecting' },
];

function ToolButton({ icon: Icon, label, shortcut, tip, active, danger, onClick }) {
  return (
    <button
      type="button"
      title={`${label}${shortcut ? ` (${shortcut})` : ''}${tip ? ` — ${tip}` : ''}`}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={`relative flex h-11 w-11 flex-none items-center justify-center rounded-xl transition-colors duration-200 lg:w-full lg:justify-start lg:gap-3 lg:px-3 ${
        active ? (danger ? 'bg-red-600 text-white shadow' : 'bg-pm-600 text-white shadow') : 'text-slate-600 hover:bg-slate-100'
      }`}
    >
      <Icon size={18} className="flex-none" />
      <span className="hidden text-sm font-medium lg:inline">{label}</span>
      {shortcut && <kbd className="ml-auto hidden text-[10px] font-medium opacity-60 xl:inline">{shortcut}</kbd>}
    </button>
  );
}

/** Tools: a left rail on desktop, with the floors under it; a bar on a phone. */
export default function MappingToolbar({ mode, onMode, onList, onHelp, floors = [], floorId, onFloor, onManageFloors }) {
  return (
    <div className="flex flex-none items-center gap-1 overflow-x-auto border-b border-slate-200 bg-white px-2 py-1.5 lg:w-52 lg:flex-col lg:items-stretch lg:overflow-y-auto lg:overflow-x-hidden lg:border-b-0 lg:border-r lg:p-3">
      <p className="mb-1 hidden px-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400 lg:block">Tools</p>
      {TOOLS.map((tool) => (
        <ToolButton key={tool.mode} {...tool} active={mode === tool.mode} danger={tool.mode === 'delete'} onClick={() => onMode(tool.mode)} />
      ))}
      <div className="mx-1 h-6 w-px flex-none bg-slate-200 lg:mx-0 lg:my-2 lg:h-px lg:w-full" />
      <ToolButton icon={List} label="Unit list" onClick={onList} />
      <ToolButton icon={HelpCircle} label="Help" onClick={onHelp} />

      {floors.length > 0 && (
        <nav className="mt-3 hidden min-h-0 lg:block" aria-label="Floors">
          <div className="mb-1 flex items-center justify-between px-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Floors</p>
            <button type="button" className="text-xs font-semibold text-pm-600 hover:underline" onClick={onManageFloors}>Manage</button>
          </div>
          <ul className="space-y-0.5">
            {floors.map((f) => (
              <li key={f._id}>
                <button type="button" aria-current={f._id === floorId || undefined} onClick={() => onFloor(f._id)}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                          f._id === floorId ? 'bg-pm-100 font-semibold text-pm-700' : 'text-slate-600 hover:bg-slate-100'}`}>
                  <span className="truncate">{f.floorName}</span>
                  <span className="text-xs tabular-nums opacity-70">{f.stats?.total || 0}</span>
                </button>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  );
}
