// Infodatei eines Archivs: Dateiname und Pfad. Ohne DOM-Abhängigkeit, damit die Regeln testbar bleiben.
// Dateiname (ohne .md) der Infodatei eines Archivs. Ohne Eingabe heißt sie „Info“.
export function archiveInfoFileBase(infoName:string){
  return infoName.trim().replace(/\.md$/i,'').replace(/[/\\]/g,'-').trim()||'Info'
}

// Pfad der Infodatei innerhalb des Archivordners.
export function archiveInfoPath(folder:string,infoName:string){
  return `${folder}/${archiveInfoFileBase(infoName)}.md`
}
