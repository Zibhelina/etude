import '@/index.css';
import '@/components/ui/workspace.css';
import { useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowDownAZ, ArrowUpAZ, Check, Ellipsis, FileText, Layers, Moon, Pin, Plus, Sun, Undo2 } from 'lucide-react';
import { builtinTheme, themeCss, withAccent } from '../../../src/core/themes.ts';
import { Tabs, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Select, SelectItem, SelectValue } from '@/components/ui/select';
import { Popover, PopoverTrigger } from '@/components/ui/popover';
import { Action, Field, PageTitle, SearchField, Panel, ChoiceTrigger, ChoiceContent, ToolPopover, ViewOptions, ViewTabs, CommandItem, CompactMenu, ListGroup, ListRow } from '@/components/ui/workspace';
import { DropdownMenu, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger, DropdownMenuCheckboxItem } from '@/components/ui/dropdown-menu';
import './workspace.css';

function Sample({ name, spec, children }: { name:string; spec:string; children:ReactNode }) {
  return <section className="specimen"><div><h2>{name}</h2><small>{spec}</small></div><div className="lab-row">{children}</div></section>;
}
const original = [
  { name:'Graph theory', kind:'Deck', pinned:true },
  { name:'Lecture notes', kind:'Page', pinned:false },
  { name:'Reading list', kind:'Page', pinned:true },
];
function Reference() {
  const [dark, setDark] = useState(true);
  const [name, setName] = useState('');
  const [kind, setKind] = useState('Page');
  const [items, setItems] = useState(original);
  const [q, setQ] = useState('');
  const [descending, setDescending] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [view, setView] = useState('All');
  const [groupBy, setGroupBy] = useState<'format' | 'act' | 'folder'>('format');
  const [open, setOpen] = useState(false);
  const [dates, setDates] = useState(true);
  const touch = matchMedia('(pointer:coarse)').matches;
  const size = (n:number) => touch ? 44 : n;
  const theme = withAccent(builtinTheme(dark ? 'night' : 'snow')!, dark ? '#7db0b3' : '#286d68');
  const query = q.toLocaleLowerCase().trim();
  const filtered = items.filter(item => (view === 'All' || item.kind === view) && (!pinned || item.pinned) && item.name.toLocaleLowerCase().includes(query))
    .sort((a,b) => (descending ? -1 : 1) * a.name.localeCompare(b.name));
  const invalid = !!name.trim() && items.some(i => i.name.toLowerCase() === name.trim().toLowerCase());
  function add() {
    if (!name.trim() || invalid) return;
    setItems([...items,{name:name.trim(), kind, pinned:false}]); setQ(''); setName(''); setView('All'); setPinned(false);
  }
  function reset() { setName(''); setItems(original); setQ(''); setKind('Page'); setDescending(false); setPinned(false); setView('All'); }
  return <>
    <style>{themeCss(theme)}</style>
    <header><PageTitle>Workspace controls</PageTitle><Action variant="ghost" icon aria-label="Switch theme" onClick={() => { document.documentElement.classList.toggle('dark', !dark); setDark(!dark); }}>{dark ? <Sun/> : <Moon/>}</Action></header>
    <Sample name="Actions" spec={`${size(32)} px · 8 px corners`}>
      <Action onClick={add} disabled={!name.trim() || invalid}><Plus/>Add</Action>
      <Action variant="outline" onClick={reset}><Undo2/>Reset</Action>
      <Action variant="ghost" aria-pressed={pinned} onClick={() => setPinned(!pinned)}><Pin/>Pinned</Action>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild><Action variant="ghost" icon aria-label="Sort library"><Ellipsis/></Action></PopoverTrigger>
        <ToolPopover aria-label="Sort library" align="end"><div className="lab-menu">
          {[false,true].map(d => <Action key={String(d)} variant="ghost" aria-pressed={descending === d} onClick={() => {setDescending(d);setOpen(false);}}>{d ? <ArrowUpAZ/> : <ArrowDownAZ/>}{d ? 'Descending' : 'Ascending'}{descending === d && <Check/>}</Action>)}
        </div></ToolPopover>
      </Popover>
    </Sample>
    <Sample name="Fields" spec={`${size(32)} px · 10 px corners`}>
      <Field aria-label="New title" value={name} placeholder="New title" aria-invalid={invalid} onChange={e => setName(e.target.value)} onKeyDown={e => {if (e.key==='Enter' && !e.nativeEvent.isComposing) add();}}/>
      <Select value={kind} onValueChange={setKind}>
        <ChoiceTrigger aria-label="Type"><SelectValue/></ChoiceTrigger>
        <ChoiceContent>{['Page','Deck'].map(k => <SelectItem key={k} value={k}>{k}</SelectItem>)}</ChoiceContent>
      </Select>
      {invalid && <small role="alert">Title already in use</small>}
    </Sample>
    <Sample name="Search" spec={`${size(34)} px · 10 px corners`}>
      <SearchField aria-label="Search library" placeholder="Search library" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if(e.key==='Escape') setQ(''); }} clear={q ? { label:'Clear search', run:() => setQ('') } : undefined}/>
    </Sample>
    <Sample name="Roomy search" spec="44 px · 10 px corners">
      <SearchField size="roomy" aria-label="Search cards" placeholder="Search cards" />
    </Sample>
    <Sample name="Prominent search" spec="54 px · 10 px corners">
      <SearchField prominent aria-label="Find a page" placeholder="Find a page" />
    </Sample>
    <Sample name="Cards" spec="16 px inset · 12 px corners">
      {['Page','Deck'].map(k => <Panel key={k}>{k === 'Deck' ? <Layers size={18}/> : <FileText size={18}/>}<h3>{k}s</h3><small>{items.filter(i => i.kind===k).length} in library</small></Panel>)}
    </Sample>
    <Sample name="Grouped list" spec={`${size(36)} px · compact menu`}>
      <ListGroup label="Recent" tools={<DropdownMenu>
        <DropdownMenuTrigger asChild><Action icon variant="ghost" aria-label="List options"><Ellipsis /></Action></DropdownMenuTrigger>
        <CompactMenu align="end">
          <DropdownMenuLabel>Sort by name</DropdownMenuLabel>
          {[false, true].map(d => <CommandItem key={String(d)} icon={d ? <ArrowUpAZ /> : <ArrowDownAZ />}
            trailing={descending === d && <Check size={15} />} onSelect={() => setDescending(d)}>{d ? 'Descending' : 'Ascending'}</CommandItem>)}
          <DropdownMenuSeparator />
          <DropdownMenuCheckboxItem checked={dates} onCheckedChange={setDates}>Show dates</DropdownMenuCheckboxItem>
        </CompactMenu>
      </DropdownMenu>}>
        {filtered.map(i => <ListRow key={i.name} icon={i.kind === 'Deck' ? <Layers size={16}/> : <FileText size={16}/>}
          meta={dates && 'Jun 12'} onClick={() => setQ(i.name)} action={<Action variant="ghost" icon aria-label={`${i.pinned ? 'Unpin' : 'Pin'} ${i.name}`}
          onClick={() => setItems(items.map(item => item === i ? {...item, pinned: !item.pinned} : item))}><Pin fill={i.pinned ? 'currentColor' : 'none'}/></Action>}>{i.name}</ListRow>)}
        {!filtered.length && <small>No matches</small>}
      </ListGroup>
    </Sample>
    <div className="lab-sample"><div className="lab-line"><h2>Library</h2><small aria-live="polite">{filtered.length} of {items.length}</small></div>
      <Tabs value={view} onValueChange={setView}>
        <ViewTabs aria-label="Library views">{['All','Page','Deck'].map(k => <TabsTrigger key={k} value={k}>{k==='All' ? k : k+'s'}</TabsTrigger>)}</ViewTabs>
        {['All','Page','Deck'].map(k => <TabsContent value={k} key={k}>
          {filtered.map(i => <div key={i.name} className="lab-result">{i.kind==='Page' ? <FileText size={16}/> : <Layers size={16}/>}<strong>{i.name}</strong>{i.pinned && <Pin size={13} role="img" aria-label="Pinned"/>}<small>{i.kind}</small></div>)}
          {!filtered.length && <div className="lab-result">No matches</div>}
        </TabsContent>)}
      </Tabs>
    </div>
    <Sample name="View options" spec={`${size(34)} px · radio pills`}>
      <ViewOptions<'format' | 'act' | 'folder'> label="Group by" value={groupBy} options={[['format', 'Format'], ['act', 'Activity'], ['folder', 'Folder']]} onChange={setGroupBy} />
    </Sample>
  </>;
}
createRoot(document.getElementById('reference')!).render(<Reference/>);
