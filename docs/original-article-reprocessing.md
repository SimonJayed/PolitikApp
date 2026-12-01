# Reprocess saved original article layouts

The backend can restore a verified publisher layout when a reader opens Read Original. For historical DA and Official Gazette articles, the command below can save the verified layout ahead of time so readers can open and refresh the article without a publisher request.

From `backend`, package the backend with `mvn package`. Use the deployment's `DATABASE_URL`, `DATABASE_USERNAME`, and `DATABASE_PASSWORD` environment variables. The command also reads the ignored local `.env` when present.

Run a preview with the UUIDs of the published DA or Gazette articles you intend to reprocess.

```powershell
$jar = 'target/backend-0.0.1-SNAPSHOT.jar'
$launcher = 'org.springframework.boot.loader.launch.PropertiesLauncher'
$main = '-Dloader.main=com.politikapp.backend.news.service.OriginalArticleBackfillCommand'
java $main -cp $jar $launcher @articleIds
```

Set `$articleIds` to an array of the selected UUID strings before running the command. `READY` reports the paragraph count and source used. `ALREADY_STRUCTURED` means the record already has a saved layout. `NO_VERIFIED_LAYOUT` leaves the saved copy available for reading.

After reviewing the output and obtaining approval for the target database, append `--apply` to the same command. Apply fetches and verifies the source again and writes only the original layout and optional archive citation inside `extraction_data`. It updates the existing rows in one transaction and rolls the batch back if a row changes between its read and update. A repeat run skips records with a saved layout.

Deploy the updated backend and frontend, then open and refresh Read Original for the reprocessed records. The original-layout endpoint is `GET /api/news/{id}/original`. It exposes the saved markup and any archive citation while the Summary route continues to use the reviewed summary.
