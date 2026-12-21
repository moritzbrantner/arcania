import { useState } from "react";
import type { CardSearch } from "./cardDraftSearch";

/**
 * Library search form. The submitted query lives in the URL (`q`), so it is applied on submit rather
 * than per keystroke; render it with `key={query}` so the field follows back/forward navigation.
 */
export function CardDraftLibrarySearch({ query, search, shown, total, onSearch }: {
  query: string;
  search: CardSearch;
  shown: number;
  total: number;
  onSearch: (query: string) => void;
}) {
  const [input, setInput] = useState(query);
  return (
    <form role="search" aria-label="Search Drafts" className="card-drafts-search" onSubmit={(event) => { event.preventDefault(); onSearch(input); }}>
      <label className="workshop-field">
        <span>Search Drafts</span>
        <input type="search" value={input} aria-describedby="card-drafts-search-help" onChange={(event) => setInput(event.target.value)} />
      </label>
      <div className="card-draft-actions">
        <button type="submit" className="secondary-link">Search</button>
        {query ? <button type="button" className="secondary-link" onClick={() => onSearch("")}>Clear search</button> : null}
      </div>
      <p id="card-drafts-search-help" className="card-drafts-search-help">
        Words match name and text. Filters: <code>type:spell</code> <code>effect:damage</code> <code>tag:fire</code> <code>rarity:rare</code> <code>cost&lt;=3</code> <code>range&gt;=2</code>; <code>-</code> excludes.
      </p>
      {search.status === "invalid"
        ? <div role="alert"><p>This search was not applied:</p><ul>{search.problems.map((problem) => <li key={problem}>{problem}</li>)}</ul></div>
        : query ? <p role="status">{shown === 0 ? "No Drafts match this search." : `Showing ${shown} of ${total} Drafts.`}</p> : null}
    </form>
  );
}
