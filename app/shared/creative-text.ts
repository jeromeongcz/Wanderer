/** Technical safety ceiling, not a recommended creative description length.
 * Keep descriptions as detailed as the shot requires; provider budgets are separate. */
export const creativeTextSafetyMax=4000;
export function creativeTextProblem(value:unknown,label:string,required=true,max=creativeTextSafetyMax):string|null {
 if(typeof value!=='string')return label+' must be text.';
 if(value.includes('\0'))return label+' contains a null character.';
 if(required&&!value.trim())return label+' is required.';
 const length=value.trim().length;
 if(length>max)return label+' is '+length+' characters; maximum is '+max+' (technical safety limit).';
 return null;
}
