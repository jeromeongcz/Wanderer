/// <reference types="vite/client" />
import { Check } from 'lucide-react';
import { kinds } from '../shared/model.ts';
import shortStory from './content-samples/short-story.svg?inline';
import series from './content-samples/series.svg?inline';
import discoveries from './content-samples/discoveries.svg?inline';
import mysteries from './content-samples/mysteries.svg?inline';
import folklore from './content-samples/folklore.svg?inline';
import documentary from './content-samples/documentary.svg?inline';
import science from './content-samples/science.svg?inline';
import custom from './content-samples/custom.svg?inline';

const samples = {
  'Original short story': [shortStory, 'Tell a complete story in one video.'],
  'Original series': [series, 'Build a world that spans episodes.'],
  'Facts & discoveries': [discoveries, 'Bring real-world curiosities to life.'],
  Mysteries: [mysteries, 'Follow the clues and build suspense.'],
  Folklore: [folklore, 'Retell myths, legends and local tales.'],
  'History & documentary': [documentary, 'Revisit real events and people.'],
  'Science & education': [science, 'Make a big idea easy to understand.'],
  Custom: [custom, 'Start with your own format.'],
} satisfies Record<(typeof kinds)[number], [string, string]>;

export function ContentTypeGallery({value}:{value?:string}) {
  return <fieldset className="content-types" aria-describedby="content-type-hint">
    <legend>Content type</legend>
    <p id="content-type-hint">Pick a format to shape your project. The images are examples, not project artwork.</p>
    <div className="content-type-grid">
      {kinds.map((kind, i)=>{
        const [image,description]=samples[kind];
        return <label key={kind} className="content-type-option">
          <input className="content-type-radio" type="radio" name="kind" value={kind} defaultChecked={value?kind===value:i===0}
            aria-labelledby={`kind-title-${i}`} aria-describedby={`kind-description-${i}`}/>
          <span className="content-type-card">
            <span className="content-type-cover">
              <img src={image} alt="" width={480} height={270}/>
              <span className="content-type-check" aria-hidden="true"><Check size={15}/></span>
            </span>
            <span className="content-type-copy">
              <strong id={`kind-title-${i}`}>{kind}</strong>
              <small id={`kind-description-${i}`}>{description}</small>
            </span>
          </span>
        </label>;
      })}
    </div>
  </fieldset>;
}
