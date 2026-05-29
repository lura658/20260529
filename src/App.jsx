import { useState, useRef, useEffect } from 'react'
import './App.css'

function App() {
  const [events, setEvents] = useState([])
  const [categories, setCategories] = useState(['工作', '生活', '重要'])
  const [newCategory, setNewCategory] = useState('')
  const [gasUrl, setGasUrl] = useState('https://script.google.com/macros/s/AKfycbx9rTkqbkDDCJdQgT2q0V4XNW63OLPdHey64j2eXfeGlUnmo5TqhOquJ7BvEXqgkDNnJA/exec')
  const [form, setForm] = useState({ title: '', start: '', end: '', category: '工作', description: '' })
  
  const fileInputRef = useRef(null)

  // 處理表單變更
  const handleFormChange = (e) => {
    const { name, value } = e.target
    setForm(prev => ({ ...prev, [name]: value }))
  }

  // 新增分類
  const handleAddCategory = () => {
    if (newCategory && !categories.includes(newCategory)) {
      setCategories(prev => [...prev, newCategory])
      setForm(prev => ({ ...prev, category: newCategory }))
      setNewCategory('')
    }
  }

  // 新增：包含自動同步至 Sheets 的更新事件方法 (有變動自動上傳)
  const updateEventsAndSync = (updatedEvents) => {
    setEvents(updatedEvents)
    if (gasUrl) {
      fetch(gasUrl, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updatedEvents)
      }).catch(err => console.error("自動同步上傳失敗", err))
    }
  }

  // 新增事件
  const handleAddEvent = (e) => {
    e.preventDefault()
    const newEvent = { ...form, id: new Date().getTime().toString() }
    updateEventsAndSync([...events, newEvent])
    setForm({ title: '', start: '', end: '', category: categories[0], description: '' })
  }

  // 下載 (匯出) ICS 檔案
  const handleExportICS = () => {
    let icsContent = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//My Calendar App//TW\r\n"
    
    events.forEach(ev => {
      const formatICSDate = (dateStr) => {
        const d = new Date(dateStr)
        return d.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z'
      }
      
      icsContent += "BEGIN:VEVENT\r\n"
      icsContent += `UID:${ev.id}@mycalendar.local\r\n`
      icsContent += `SUMMARY:${ev.title}\r\n`
      if(ev.start) icsContent += `DTSTART:${formatICSDate(ev.start)}\r\n`
      if(ev.end) icsContent += `DTEND:${formatICSDate(ev.end)}\r\n`
      if(ev.category) icsContent += `CATEGORIES:${ev.category}\r\n`
      if(ev.description) icsContent += `DESCRIPTION:${ev.description}\r\n`
      icsContent += "END:VEVENT\r\n"
    })
    
    icsContent += "END:VCALENDAR\r\n"
    
    const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = 'calendar-events.ics'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  // 讀取 (匯入) ICS 檔案
  const handleImportICS = (e) => {
    const file = e.target.files[0]
    if (!file) return
    
    const reader = new FileReader()
    reader.onload = (event) => {
      const content = event.target.result
      const lines = content.split(/\r?\n/)
      let parsedEvents = []
      let currentEvent = null

      // 解析 ICS 日期格式為 YYYY-MM-DDTHH:mm (HTML datetime-local)
      const parseICSDate = (icsDate) => {
        if (!icsDate) return ''
        const str = icsDate.replace('Z', '')
        if (str.length >= 15) return `${str.substring(0,4)}-${str.substring(4,6)}-${str.substring(6,8)}T${str.substring(9,11)}:${str.substring(11,13)}`
        return ''
      }

      for (let line of lines) {
        if (line.startsWith('BEGIN:VEVENT')) {
          currentEvent = { id: new Date().getTime().toString() + Math.random().toString(36).substring(7) }
        } else if (line.startsWith('END:VEVENT') && currentEvent) {
          parsedEvents.push(currentEvent)
          currentEvent = null
        } else if (currentEvent) {
          if (line.startsWith('SUMMARY:')) currentEvent.title = line.substring(8)
          if (line.startsWith('DTSTART:')) currentEvent.start = parseICSDate(line.substring(8))
          if (line.startsWith('DTEND:')) currentEvent.end = parseICSDate(line.substring(6))
          if (line.startsWith('CATEGORIES:')) currentEvent.category = line.substring(11)
          if (line.startsWith('DESCRIPTION:')) currentEvent.description = line.substring(12)
        }
      }
      updateEventsAndSync([...events, ...parsedEvents])
    }
    reader.readAsText(file)
  }

  // 從 Google Sheets 載入 (isManual 控制是否要顯示 alert)
  const loadFromGoogleSheets = async (isManual = true) => {
    if (!gasUrl) {
      if (isManual) alert("請先輸入 Google Apps Script URL")
      return
    }
    try {
      const response = await fetch(gasUrl)
      const data = await response.json()
      setEvents(data)
      if (isManual) alert("載入成功！")
    } catch (error) {
      if (isManual) alert("載入失敗: " + error.message)
    }
  }

  // 同步至 Google Sheets
  const syncToGoogleSheets = async () => {
    if (!gasUrl) return alert("請先輸入 Google Apps Script URL")
    try {
      // GAS 通常有 CORS 限制，使用 no-cors 模式發送 POST 請求
      await fetch(gasUrl, {
        method: 'POST',
        mode: 'no-cors',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(events)
      })
      alert("資料已成功送出至 Google Sheets！")
    } catch (error) {
      alert("同步失敗: " + error.message)
    }
  }

  // 新增：雙向即時更新 (定期自動從 Google Sheets 獲取最新資料)
  useEffect(() => {
    if (!gasUrl) return;
    
    // 當使用者填入 URL 時，先主動載入一次
    loadFromGoogleSheets(false);

    // 設定每 15 秒自動背景載入一次遠端資料
    const intervalId = setInterval(() => {
      loadFromGoogleSheets(false);
    }, 15000); 
    
    return () => clearInterval(intervalId);
  }, [gasUrl]); // 當 gasUrl 改變時，重新設定定時器

  // 共用的樣式設定 (美化用)
  const inputStyle = { padding: '10px', borderRadius: '6px', border: '1px solid #555', backgroundColor: '#2c2c2c', color: '#fff', width: '100%', boxSizing: 'border-box' };
  const btnStyle = { padding: '10px 15px', borderRadius: '6px', border: 'none', backgroundColor: '#3a86ff', color: '#fff', cursor: 'pointer', fontWeight: 'bold', transition: '0.2s' };
  const btnSecondary = { ...btnStyle, backgroundColor: '#444' };
  const panelStyle = { flex: 1, padding: '20px', border: '1px solid #333', borderRadius: '10px', backgroundColor: '#1e1e1e', boxShadow: '0 4px 12px rgba(0,0,0,0.2)', minWidth: '300px' };

  return (
    <div style={{ colorScheme: 'dark', backgroundColor: '#121212', minHeight: '100vh', padding: '40px 20px', color: '#e0e0e0', boxSizing: 'border-box', fontFamily: 'system-ui, sans-serif', textAlign: 'left' }}>
      <div style={{ maxWidth: '900px', margin: '0 auto' }}>
        <h1 style={{ textAlign: 'center', marginBottom: '30px', textShadow: '0 2px 4px rgba(0,0,0,0.5)' }}>
          📅 行事曆網頁 <span style={{ fontSize: '0.5em', color: '#888', verticalAlign: 'middle' }}>(雙向自動同步)</span>
        </h1>
        
        <div style={{ padding: '20px', backgroundColor: '#1e1e1e', borderRadius: '10px', marginBottom: '20px', border: '1px solid #333', boxShadow: '0 4px 12px rgba(0,0,0,0.2)' }}>
          <label style={{ display: 'block', marginBottom: '10px', fontWeight: 'bold', color: '#aaa' }}>🔗 Google Apps Script URL (填寫後即啟動自動同步)：</label>
          <input 
            type="text" 
            value={gasUrl} 
            onChange={(e) => setGasUrl(e.target.value)} 
            placeholder="貼上您部署好的 GAS Web App URL" 
            style={{ ...inputStyle, marginBottom: '15px' }} 
          />
          <div>
            <button onClick={() => loadFromGoogleSheets(true)} style={{ ...btnSecondary, marginRight: '10px' }}>⬇️ 從 Sheets 載入</button>
            <button onClick={syncToGoogleSheets} style={btnStyle}>⬆️ 儲存至 Sheets</button>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '20px', marginBottom: '20px', flexWrap: 'wrap' }}>
          <div style={panelStyle}>
            <h3 style={{ marginTop: 0, borderBottom: '1px solid #333', paddingBottom: '10px' }}>✨ 新增事項</h3>
            <form onSubmit={handleAddEvent} style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
              <input type="text" name="title" value={form.title} onChange={handleFormChange} placeholder="事項名稱" required style={inputStyle} />
              
              <div style={{ display: 'flex', gap: '10px' }}>
                <label style={{ flex: 1 }}>
                  <span style={{ display: 'block', marginBottom: '5px', fontSize: '0.9em', color: '#aaa' }}>開始時間：</span>
                  <input type="datetime-local" name="start" value={form.start} onChange={handleFormChange} required style={inputStyle} />
                </label>
                <label style={{ flex: 1 }}>
                  <span style={{ display: 'block', marginBottom: '5px', fontSize: '0.9em', color: '#aaa' }}>結束時間：</span>
                  <input type="datetime-local" name="end" value={form.end} onChange={handleFormChange} required style={inputStyle} />
                </label>
              </div>
              
              <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                <select name="category" value={form.category} onChange={handleFormChange} style={{ ...inputStyle, flex: 1, padding: '9px' }}>
                  {categories.map(cat => <option key={cat} value={cat}>{cat}</option>)}
                </select>
                <input type="text" value={newCategory} onChange={e => setNewCategory(e.target.value)} placeholder="新分類" style={{ ...inputStyle, width: '100px' }} />
                <button type="button" onClick={handleAddCategory} style={{ ...btnStyle, backgroundColor: '#28a745', padding: '9px 12px' }}>➕</button>
              </div>
              
              <textarea name="description" value={form.description} onChange={handleFormChange} placeholder="事項描述" style={{ ...inputStyle, minHeight: '80px', resize: 'vertical' }}></textarea>
              <button type="submit" style={{ ...btnStyle, marginTop: '5px' }}>確認新增</button>
            </form>
          </div>
          
          <div style={panelStyle}>
            <h3 style={{ marginTop: 0, borderBottom: '1px solid #333', paddingBottom: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              📋 事項清單
              <span style={{ fontSize: '0.8em', fontWeight: 'normal', color: '#888', backgroundColor: '#333', padding: '2px 8px', borderRadius: '10px' }}>共 {events.length} 筆</span>
            </h3>
            
            <div style={{ marginBottom: '15px' }}>
              <button onClick={() => fileInputRef.current.click()} style={{ ...btnSecondary, marginRight: '10px' }}>📂 匯入 .ics</button>
              <input type="file" accept=".ics" ref={fileInputRef} onChange={handleImportICS} style={{ display: 'none' }} />
              <button onClick={handleExportICS} style={btnSecondary}>💾 匯出 .ics</button>
            </div>
            
            <ul style={{ maxHeight: '330px', overflowY: 'auto', padding: '0', listStyle: 'none', margin: '0' }}>
              {events.map((ev, index) => (
                <li key={index} style={{ marginBottom: '10px', backgroundColor: '#2a2a2a', padding: '12px', borderRadius: '8px', borderLeft: '4px solid #3a86ff' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '8px' }}>
                    <strong style={{ fontSize: '1.1em', wordBreak: 'break-all', paddingRight: '10px' }}>{ev.title}</strong>
                    <span style={{ backgroundColor: '#444', padding: '3px 8px', borderRadius: '12px', fontSize: '0.75em', color: '#e0e0e0', whiteSpace: 'nowrap' }}>{ev.category}</span>
                  </div>
                  <div style={{ color: '#aaa', fontSize: '0.85em', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <span>🕒 {ev.start ? ev.start.replace('T', ' ') : ''} ~ {ev.end ? ev.end.replace('T', ' ') : ''}</span>
                    {ev.description && <span style={{ color: '#888' }}>📝 {ev.description}</span>}
                  </div>
                </li>
              ))}
              {events.length === 0 && (
                <div style={{ textAlign: 'center', color: '#666', padding: '40px 0' }}>
                  尚無任何事項
                </div>
              )}
            </ul>
          </div>
        </div>
      </div>
    </div>
  )
}

export default App
