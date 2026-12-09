declare module 'yt-search' {
  export interface VideoSearchResult {
    type?: string;
    videoId: string;
    title: string;
    seconds: number;
    timestamp?: string;
    views?: number;
    author?: {
      name?: string;
      url?: string;
    };
  }

  export interface SearchResult {
    videos: VideoSearchResult[];
  }

  function ytSearch(query: string): Promise<SearchResult>;
  export default ytSearch;
}
