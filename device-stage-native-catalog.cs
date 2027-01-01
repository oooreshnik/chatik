// Default compile-time catalog deliberately disabled. A separately generated
// reviewed DEV build can replace this source with one exact candidate pin. Never
// compile with a downloaded/user-supplied catalog or enable production signing
// claims. This source is not an installation authorization.
internal static class DeviceStageNativeCatalog {
    public const bool DevEnabled=false, QaFixtureEnabled=false;
    public const string Version="",ArchiveSha="",ManifestSha="",ExeSha="";
    public const int ArchiveBytes=0, ManifestBytes=0, ExeBytes=0;
}
