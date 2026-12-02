import {describe,expect,it} from 'vitest'
import {columnCaretMove,type CaretStop} from './columnCaret'

// Zwei Spalten nebeneinander, je zwei Zeilen. Spalte 1 bei x=0, Spalte 2 bei x=100.
// Offsets 0–5 gehören zu Spalte 1, 7–12 zu Spalte 2; 6 ist die Markierungszeile dazwischen.
const column=(offsets:number[],left:number,rows:[number,number])=>offsets.map((offset,i)=>({
  offset,x:left+(i%3)*10,y:rows[Math.floor(i/3)],column:left,columnRight:left+30,
}))
const plain:CaretStop[]=[
  {offset:-1,x:0,y:-1,column:null},
  ...column([0,1,2,3,4,5],0,[0,1]),
  ...column([7,8,9,10,11,12],100,[0,1]),
  {offset:13,x:0,y:2,column:null},
]
const withMarker:CaretStop[]=[
  ...plain.slice(0,7),
  {offset:6,x:0,y:0,column:null,marker:true},
  ...plain.slice(7),
]

describe('columnCaretMove horizontal', () => {
  it('links am Spaltenanfang springt ans Ende der vorherigen Spalte', () => {
    expect(columnCaretMove(plain,7,'ArrowLeft',null)?.offset).toBe(5)
  })
  it('links am Anfang der ersten Spalte springt vor den Spaltenblock', () => {
    expect(columnCaretMove(plain,0,'ArrowLeft',null)?.offset).toBe(-1)
  })
  it('rechts am Spaltenende springt an den Anfang der folgenden Spalte', () => {
    expect(columnCaretMove(plain,5,'ArrowRight',null)?.offset).toBe(7)
  })
  it('rechts am Ende der letzten Spalte verlässt den Block', () => {
    expect(columnCaretMove(plain,12,'ArrowRight',null)?.offset).toBe(13)
  })
  it('überspringt die Markierungszeile zwischen den Spalten', () => {
    expect(columnCaretMove(withMarker,7,'ArrowLeft',null)?.offset).toBe(5)
    expect(columnCaretMove(withMarker,5,'ArrowRight',null)?.offset).toBe(7)
  })
  it('innerhalb einer Spalte bleibt der Schritt in der Spalte', () => {
    expect(columnCaretMove(plain,8,'ArrowLeft',null)?.offset).toBe(7)
    expect(columnCaretMove(plain,1,'ArrowRight',null)?.offset).toBe(2)
  })
})

describe('columnCaretMove vertikal', () => {
  it('hoch in der ersten Zeile springt in die letzte Zeile der vorherigen Spalte', () => {
    // Spalte 2, obere Zeile, x=110 → Spalte 1, untere Zeile, nächste x-Lage (20) → Offset 5
    expect(columnCaretMove(plain,7,'ArrowUp',null)).toEqual({offset:5,x:20})
  })
  it('hoch nutzt die gemerkte x-Position', () => {
    expect(columnCaretMove(plain,7,'ArrowUp',0)?.offset).toBe(3)
    expect(columnCaretMove(plain,7,'ArrowUp',120)?.offset).toBe(5)
  })
  it('hoch landet bei gleichem Abstand am späteren Offset (Bildzeile: Zeilenende)', () => {
    // Spalte 1 besteht nur aus einer Bildzeile mit Anfang (3) und Ende (4) an x=0.
    const image:CaretStop[]=[
      {offset:3,x:0,y:1,column:0},
      {offset:4,x:0,y:1,column:0},
      {offset:7,x:100,y:0,column:100},
      {offset:8,x:110,y:0,column:100},
    ]
    expect(columnCaretMove(image,8,'ArrowUp',null)).toEqual({offset:4,x:0})
  })
  it('hoch in einer Bildzeile nimmt das Zeilenende, auch wenn der Anfang minimal näher liegt', () => {
    // Bild: Anfang (x=110) und Ende (x=106) liegen praktisch übereinander.
    const image:CaretStop[]=[
      {offset:239,x:110,y:1,column:98,lineStart:true},
      {offset:334,x:106,y:1,column:98,lineEnd:true},
      {offset:354,x:476,y:0,column:322},
    ]
    expect(columnCaretMove(image,354,'ArrowUp',null)).toEqual({offset:334,x:106})
  })
  it('runter in der letzten Zeile springt an die erste Position der nächsten Spalte', () => {
    expect(columnCaretMove(plain,3,'ArrowDown',null)).toEqual({offset:7,x:100})
    expect(columnCaretMove(plain,5,'ArrowDown',null)?.offset).toBe(7)
  })
  it('innerhalb einer Spalte bleibt die Bewegung dem Standardverhalten überlassen', () => {
    expect(columnCaretMove(plain,2,'ArrowDown',null)).toBeNull()
    expect(columnCaretMove(plain,10,'ArrowUp',null)).toBeNull()
  })
  it('oben in der ersten Spalte und unten in der letzten Spalte bleibt der Caret stehen', () => {
    expect(columnCaretMove(plain,0,'ArrowUp',null)).toBeNull()
    expect(columnCaretMove(plain,11,'ArrowDown',null)).toBeNull()
  })
})

describe('columnCaretMove außerhalb von Spalten', () => {
  it('liefert null für Stationen ohne Spalte und für Markierungszeilen', () => {
    expect(columnCaretMove(plain,-1,'ArrowLeft',null)).toBeNull()
    expect(columnCaretMove(withMarker,6,'ArrowRight',null)).toBeNull()
  })
  it('liefert null für Offsets, die keine Station sind', () => {
    expect(columnCaretMove(plain,99,'ArrowRight',null)).toBeNull()
  })
  it('runter von außerhalb in die nächste Zeile springt in die erste Spalte', () => {
    expect(columnCaretMove(plain,-1,'ArrowDown',null)).toEqual({offset:0,x:0})
  })
  it('hoch von außerhalb aus der nächsten Zeile springt in die letzte Spalte, untere Zeile', () => {
    // Caret nach dem Block (x=0): nächste Position in der unteren Zeile der letzten Spalte ist Offset 10 (x=100).
    expect(columnCaretMove(plain,13,'ArrowUp',null)).toEqual({offset:10,x:100})
    expect(columnCaretMove(plain,13,'ArrowUp',120)).toEqual({offset:12,x:120})
  })
  it('runter von außerhalb nimmt die x-Lage in der ersten Zeile der ersten Spalte', () => {
    expect(columnCaretMove(plain,-1,'ArrowDown',25)).toEqual({offset:2,x:20})
  })
  it('runter von außerhalb rechts der ersten Spalte springt ans Ende der ersten Zeile', () => {
    const lines:CaretStop[]=[
      {offset:-1,x:0,y:-1,column:null},
      {offset:0,x:0,y:0,column:0,columnRight:30},
      {offset:1,x:10,y:0,column:0,columnRight:30},
      {offset:2,x:20,y:0,column:0,columnRight:30,lineEnd:true},
      {offset:3,x:0,y:1,column:0,columnRight:30},
      {offset:4,x:10,y:1,column:0,columnRight:30},
      {offset:5,x:20,y:1,column:0,columnRight:30,lineEnd:true},
    ]
    expect(columnCaretMove(lines,-1,'ArrowDown',50)).toEqual({offset:2,x:20})
  })
  it('hoch von außerhalb rechts der letzten Spalte springt ans Ende der letzten Zeile', () => {
    const lines:CaretStop[]=[
      {offset:0,x:0,y:0,column:0,columnRight:30},
      {offset:1,x:10,y:0,column:0,columnRight:30,lineEnd:true},
      {offset:2,x:0,y:1,column:0,columnRight:30},
      {offset:3,x:10,y:1,column:0,columnRight:30,lineEnd:true},
      {offset:4,x:0,y:2,column:null},
    ]
    expect(columnCaretMove(lines,4,'ArrowUp',50)).toEqual({offset:3,x:10})
    expect(columnCaretMove(lines,4,'ArrowUp',null)).toEqual({offset:2,x:0})
  })
  it('springt von außerhalb nicht über Textzeilen hinweg in einen Spaltenblock', () => {
    const gap:CaretStop[]=[
      {offset:-2,x:0,y:-2,column:null},
      {offset:-1,x:0,y:-1,column:null},
      ...column([0,1,2],0,[0,0]),
    ]
    expect(columnCaretMove(gap,-2,'ArrowDown',null)).toBeNull()
    expect(columnCaretMove(gap,-1,'ArrowDown',null)).toEqual({offset:0,x:0})
  })
  it('hoch von außerhalb vor dem Block bleibt beim Standardverhalten', () => {
    expect(columnCaretMove(plain,-1,'ArrowUp',null)).toBeNull()
    expect(columnCaretMove(plain,13,'ArrowDown',null)).toBeNull()
  })
})
