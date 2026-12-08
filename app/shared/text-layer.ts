// Exact wording placed flat on complete shot artwork. Positions and sizes are fractions of the
// picture, so a saved layer reopens the same way whatever size it is shown at.
export type TextBox={text:string;x:number;y:number;width:number;size:number;font:'serif'|'sans';color:string;background:string|null;align:'left'|'center'|'right';rotation:number};
export type TextLayer={source:string;boxes:TextBox[]};

export const maxTextBoxes=8,maxTextLength=1200;
const lineHeight=1.2,padding=.3;
const families={serif:'Georgia, "Times New Roman", serif',sans:'Helvetica, Arial, sans-serif'};

/** The wording a frame must show. "None" is how a plan says it needs none. */
export function requiredText(value:unknown):string{
  const text=typeof value==='string'?value.trim():'';
  return /^(?:none|no(?: visible)? text|n\/a|-)?\.?$/i.test(text)?'':text;
}

export function newTextBox(text:string,index=0):TextBox{
  return {text,x:.1,y:Math.min(.8,.1+index*.15),width:.8,size:.05,font:'sans',color:'#111111',background:'#ffffff',align:'center',rotation:0};
}

const color=(v:unknown)=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v);
const within=(v:unknown,low:number,high:number)=>typeof v==='number'&&Number.isFinite(v)&&v>=low&&v<=high;

export function parseTextLayer(value:unknown):TextLayer{
  const layer=value as Partial<TextLayer>|null;
  if(!layer||typeof layer.source!=='string'||!/^[\w-]{1,64}$/.test(layer.source))throw new Error('Choose the saved artwork the text belongs to.');
  if(!Array.isArray(layer.boxes)||!layer.boxes.length||layer.boxes.length>maxTextBoxes)throw new Error(`Add between 1 and ${maxTextBoxes} text boxes.`);
  const boxes=layer.boxes.map((b:Partial<TextBox>)=>{
    if(!b||typeof b.text!=='string'||!b.text.trim())throw new Error('Every text box needs wording.');
    if(!within(b.x,-.5,1)||!within(b.y,-.5,1)||!within(b.width,.05,1.5)||!within(b.size,.01,.3)||!within(b.rotation,-180,180))throw new Error('A text box has a position or size outside the picture.');
    if(!['serif','sans'].includes(b.font!)||!['left','center','right'].includes(b.align!)||!color(b.color)||!(b.background===null||color(b.background)))throw new Error('A text box has an unsupported style.');
    return {text:b.text,x:b.x!,y:b.y!,width:b.width!,size:b.size!,font:b.font!,color:b.color!,background:b.background!,align:b.align!,rotation:b.rotation!};
  });
  if(boxes.reduce((n,b)=>n+b.text.length,0)>maxTextLength)throw new Error(`Keep the wording under ${maxTextLength} characters.`);
  return {source:layer.source,boxes};
}

/** Wraps at spaces and keeps every character: a word wider than the box stays whole. */
export function wrapText(text:string,maxWidth:number,measure:(line:string)=>number):string[]{
  return text.split('\n').flatMap(paragraph=>{
    const lines:string[]=[];
    for(const word of paragraph.split(/\s+/).filter(Boolean)){
      const last=lines.at(-1);
      if(last!==undefined&&measure(last+' '+word)<=maxWidth)lines[lines.length-1]=last+' '+word;
      else lines.push(word);
    }
    return lines.length?lines:[''];
  });
}

type Context=Pick<CanvasRenderingContext2D,'save'|'restore'|'translate'|'rotate'|'fillRect'|'fillText'|'measureText'|'font'|'fillStyle'|'textAlign'|'textBaseline'>;
export type Rect={x:number;y:number;w:number;h:number};

/** Draws the boxes over the picture and returns each one's unrotated bounds in pixels. */
export function drawTextBoxes(context:Context,boxes:TextBox[],width:number,height:number):Rect[]{
  return boxes.map(box=>{
    context.save();
    const size=box.size*height,inner=box.width*width,pad=size*padding;
    context.font=`${size}px ${families[box.font]}`;
    const lines=wrapText(box.text,inner-pad*2,line=>context.measureText(line).width);
    const rect={x:box.x*width,y:box.y*height,w:inner,h:lines.length*size*lineHeight+pad*2};
    context.translate(rect.x+rect.w/2,rect.y+rect.h/2);
    context.rotate(box.rotation*Math.PI/180);
    if(box.background){context.fillStyle=box.background;context.fillRect(-rect.w/2,-rect.h/2,rect.w,rect.h);}
    context.fillStyle=box.color;context.textAlign=box.align;context.textBaseline='middle';
    const x=box.align==='left'?-rect.w/2+pad:box.align==='right'?rect.w/2-pad:0;
    lines.forEach((line,i)=>context.fillText(line,x,-rect.h/2+pad+size*lineHeight*(i+.5)));
    context.restore();
    return rect;
  });
}
