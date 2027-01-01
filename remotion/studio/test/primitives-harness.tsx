// Dev-only gallery for the V2 design-system primitives (Phase 3 Tasks 3/4/5 and
// the Task 7 demo screenshots). Not imported by the app; served by
// studio/test/primitives-e2e.mjs. Layout uses inline styles because Tailwind
// only scans App.tsx and components/ — the primitives' own classes are covered.
import type {CSSProperties} from 'react';
import {createRoot} from 'react-dom/client';
import {SettingsIcon} from 'lucide-react';
import '../theme.css';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Textarea} from '@/components/ui/textarea';
import {NativeSelect} from '@/components/ui/native-select';
import {Checkbox} from '@/components/ui/checkbox';
import {Progress} from '@/components/ui/progress';
import {Tabs,TabsContent,TabsList,TabsTrigger} from '@/components/ui/tabs';
import {CollapsibleSection} from '@/components/ui/collapsible';
import {ResizableHandle,ResizablePanel,ResizablePanelGroup} from '@/components/ui/resizable';
import {Dialog,DialogContent,DialogDescription,DialogTitle,DialogTrigger} from '@/components/ui/dialog';

const page:CSSProperties={maxWidth:1200,margin:'0 auto',padding:16,display:'grid',gap:12,alignItems:'start'};
const section:CSSProperties={display:'grid',gap:10,padding:12,border:'1px solid var(--line)',borderRadius:8,background:'var(--panel)',minWidth:0};
const heading:CSSProperties={margin:0,fontSize:12,fontWeight:600,textTransform:'uppercase',letterSpacing:'.06em',color:'var(--muted)'};
const row:CSSProperties={display:'flex',flexWrap:'wrap',gap:8,alignItems:'center',minWidth:0};
const label:CSSProperties={fontSize:12,color:'var(--muted)'};
const group:CSSProperties={display:'grid',gap:6,minWidth:0};

function Harness(){
  return (
    <div style={page} data-harness="root">
      <header style={{display:'flex',alignItems:'baseline',gap:10,flexWrap:'wrap'}}>
        <h1 style={{margin:0,fontSize:18,fontWeight:600}}>REMAIN Studio V2 — primitives</h1>
        <span style={label}>dev-only design-system gallery; not part of the app</span>
      </header>

      <section style={section} data-harness="buttons" aria-label="Button variants and sizes">
        <h2 style={heading}>Buttons</h2>
        <div style={row}>
          <Button>Default</Button>
          <Button variant="destructive">Destructive</Button>
          <Button variant="outline">Outline</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="link">Link</Button>
        </div>
        <div style={row}>
          <Button size="xs">Extra small</Button>
          <Button size="sm">Small</Button>
          <Button size="default">Default</Button>
          <Button size="lg">Large</Button>
          <Button size="icon" aria-label="Cài đặt"><SettingsIcon/></Button>
        </div>
        <div style={row}>
          <Button disabled>Disabled</Button>
          <Button variant="destructive" disabled>Disabled destructive</Button>
          <Button variant="outline" disabled>Disabled outline</Button>
          <Button variant="secondary" disabled>Disabled secondary</Button>
        </div>
      </section>

      <section style={section} data-harness="fields" aria-label="Form fields">
        <h2 style={heading}>Fields</h2>
        <div style={row}>
          <div style={group}>
            <label style={label} htmlFor="harness-input">Tên phương thức</label>
            <Input id="harness-input" placeholder="Nhập giá trị…"/>
          </div>
          <div style={group}>
            <label style={label} htmlFor="harness-input-disabled">Khóa</label>
            <Input id="harness-input-disabled" value="không sửa được" disabled/>
          </div>
          <div style={group}>
            <label style={label} htmlFor="harness-input-invalid">Không hợp lệ</label>
            <Input id="harness-input-invalid" aria-invalid="true" defaultValue="lỗi"/>
          </div>
        </div>
        <div style={row}>
          <div style={group}>
            <label style={label} htmlFor="harness-select">Hiệu ứng</label>
            <NativeSelect id="harness-select" defaultValue="classic">
              <option value="classic">Classic</option>
              <option value="aurora">Aurora</option>
              <option value="whisper">Whisper</option>
            </NativeSelect>
          </div>
          <div style={group}>
            <label style={label} htmlFor="harness-select-disabled">Khóa</label>
            <NativeSelect id="harness-select-disabled" disabled defaultValue="aurora">
              <option value="aurora">Aurora</option>
            </NativeSelect>
          </div>
        </div>
        <div style={group}>
          <label style={label} htmlFor="harness-textarea">Lời bài hát</label>
          <Textarea id="harness-textarea" rows={3} placeholder="[00:00.00]Câu lời…"/>
        </div>
      </section>

      <section style={section} data-harness="choices" aria-label="Checkbox and progress">
        <h2 style={heading}>Checkbox & progress</h2>
        <div style={row}>
          <label style={{display:'flex',alignItems:'center',gap:8,fontSize:14}}>
            <Checkbox checked onChange={()=>{}}/> Đã canh xong
          </label>
          <label style={{display:'flex',alignItems:'center',gap:8,fontSize:14}}>
            <Checkbox defaultChecked={false} onChange={()=>{}}/> Chưa canh
          </label>
          <label style={{display:'flex',alignItems:'center',gap:8,fontSize:14,color:'var(--muted)'}}>
            <Checkbox checked disabled onChange={()=>{}}/> Khóa (đã chọn)
          </label>
        </div>
        <div style={group}>
          <span style={label}>Tiến trình xuất 60%</span>
          <Progress value={60} aria-label="Tiến trình"/>
        </div>
      </section>

      <section style={section} data-harness="tabs" aria-label="Tabs">
        <h2 style={heading}>Tabs</h2>
        <Tabs defaultValue="typography">
          <TabsList aria-label="Thiết lập chữ">
            <TabsTrigger value="typography">Typography</TabsTrigger>
            <TabsTrigger value="appearance">Appearance</TabsTrigger>
            <TabsTrigger value="layout">Layout</TabsTrigger>
          </TabsList>
          <TabsContent value="typography"><p style={{margin:0,fontSize:14}}>Nội dung typography.</p></TabsContent>
          <TabsContent value="appearance"><p style={{margin:0,fontSize:14}}>Nội dung appearance.</p></TabsContent>
          <TabsContent value="layout"><p style={{margin:0,fontSize:14}}>Nội dung layout.</p></TabsContent>
        </Tabs>
      </section>

      <section style={section} data-harness="collapsible" aria-label="Collapsible sections">
        <h2 style={heading}>Collapsible inspector sections</h2>
        {(['Typography','Appearance','Layout','Animation','Transform & 3D'] as const).map((title,index)=>(
          <CollapsibleSection key={title} title={title} defaultOpen={index===0} data-harness-section={title}>
            <p style={{margin:'0 0 8px'}}>Cài đặt {title.toLowerCase()} — nội dung ví dụ.</p>
            <Button size="sm" variant="outline" data-harness="collapse-action">Thao tác trong mục</Button>
          </CollapsibleSection>
        ))}
      </section>

      <section style={section} data-harness="resizable" aria-label="Resizable panels">
        <h2 style={heading}>Resizable panels</h2>
        <div style={group}>
          <span style={label}>Ngang (cột)</span>
          <ResizablePanelGroup orientation="horizontal" style={{height:120}} data-harness="h-group">
            <ResizablePanel defaultSize={50} data-harness="h-panel-a"><div style={{padding:8,fontSize:13}}>Panel A</div></ResizablePanel>
            <ResizableHandle/>
            <ResizablePanel defaultSize={50} data-harness="h-panel-b"><div style={{padding:8,fontSize:13}}>Panel B</div></ResizablePanel>
          </ResizablePanelGroup>
        </div>
        <div style={group}>
          <span style={label}>Dọc (hàng)</span>
          <ResizablePanelGroup orientation="vertical" style={{height:120}} data-harness="v-group">
            <ResizablePanel defaultSize={50} data-harness="v-panel-a"><div style={{padding:8,fontSize:13}}>Panel C</div></ResizablePanel>
            <ResizableHandle/>
            <ResizablePanel defaultSize={50} data-harness="v-panel-b"><div style={{padding:8,fontSize:13}}>Panel D</div></ResizablePanel>
          </ResizablePanelGroup>
        </div>
        <div style={group}>
          <span style={label}>Tay nắm khóa (disabled)</span>
          <ResizablePanelGroup orientation="horizontal" style={{height:72}} data-harness="locked-group">
            <ResizablePanel defaultSize={50}><div style={{padding:8,fontSize:13}}>Không kéo được</div></ResizablePanel>
            <ResizableHandle disabled/>
            <ResizablePanel defaultSize={50}><div style={{padding:8,fontSize:13}}>Cố định</div></ResizablePanel>
          </ResizablePanelGroup>
        </div>
      </section>

      <section style={section} data-harness="dialog" aria-label="Dialog">
        <h2 style={heading}>Dialog</h2>
        <Dialog>
          <DialogTrigger asChild><Button variant="outline">Mở hộp thoại</Button></DialogTrigger>
          <DialogContent>
            <DialogTitle>Thiết lập xuất video</DialogTitle>
            <DialogDescription>Hộp thoại ví dụ cho primitive dialog.</DialogDescription>
            <div style={{display:'flex',justifyContent:'flex-end'}}><Button>Đồng ý</Button></div>
          </DialogContent>
        </Dialog>
      </section>
    </div>
  );
}

const rootElement=document.getElementById('root')!;
createRoot(rootElement).render(<Harness/>);