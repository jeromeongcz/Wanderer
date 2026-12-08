// Wording placed on complete shot artwork: validation, wrapping and required text.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {newTextBox,parseTextLayer,requiredText,wrapText,maxTextBoxes} from '../app/shared/text-layer.ts';

test('wrapping keeps every character of the authored wording',()=>{
  const text="Don't get off at the ground floor. That's where they found your body.";
  const lines=wrapText(text,20,line=>line.length);
  assert.ok(lines.length>1&&lines.every(line=>line.length<=20));
  assert.equal(lines.join(' '),text);
  assert.deepEqual(wrapText('Unbreakablewordlongerthanbox ok\nsecond',5,line=>line.length),['Unbreakablewordlongerthanbox','ok','second']);
});

test('a plan that says "None." requires no wording',()=>{
  for(const none of ['None.','none','No text','N/A','',null,undefined])assert.equal(requiredText(none),'');
  assert.equal(requiredText(' Ground floor '),'Ground floor');
  assert.equal(requiredText('None of them returned'),'None of them returned');
});

test('a text layer is bounded and carries only known settings',()=>{
  const box=newTextBox('Ground floor');
  assert.deepEqual(parseTextLayer({source:'abc',boxes:[{...box,extra:1}]}),{source:'abc',boxes:[box]});
  for(const bad of [null,{source:'../x',boxes:[box]},{source:'abc',boxes:[]},{source:'abc',boxes:Array(maxTextBoxes+1).fill(box)},
    {source:'abc',boxes:[{...box,text:' '}]},{source:'abc',boxes:[{...box,size:2}]},{source:'abc',boxes:[{...box,x:NaN}]},
    {source:'abc',boxes:[{...box,background:'url(x)'}]},{source:'abc',boxes:Array(4).fill({...box,text:'a'.repeat(400)})}])
    assert.throws(()=>parseTextLayer(bad));
});
