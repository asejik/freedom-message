export interface SermonListItem {
  id: string;
  title: string;
  date_preached: string;
  preachers: { id: string; name: string } | null;
  series: { id: string; name: string } | null;
}

export interface SermonDetail extends SermonListItem {
  transcript_text: string | null;
}
