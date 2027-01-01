"""Synthetic package format/preflight tests. No real build, module, device or install."""
import io
import json
from pathlib import Path
import shutil
import subprocess
import unittest
from unittest.mock import patch
import zipfile

from package_candidate import (BuildBlocked, ENTRYPOINT, MAX_FILE, build_candidate,
    canonical_json, is_windows_x64_pe, make_candidate_bytes, sha, verified_test_count)


class CandidatePackageTests(unittest.TestCase):
    def test_exact_canonical_archive_and_pins_deterministic(self):
        data=b"synthetic-only fixture payload"
        m,z,p=make_candidate_bytes("0.1.0-candidate",data)
        self.assertEqual((m,z,p),make_candidate_bytes("0.1.0-candidate",data))
        manifest=json.loads(m)
        self.assertEqual(m,canonical_json(manifest))
        self.assertEqual(manifest["entrypoint"],ENTRYPOINT)
        self.assertEqual(manifest["models"][1],{"model":"m5sticks3","support":"unverified","capabilities":[]})
        self.assertEqual(manifest["files"],[{"name":ENTRYPOINT,"bytes":len(data),"sha256":sha(data)}])
        self.assertEqual(p["archiveSha256"],sha(z));self.assertEqual(p["archiveBytes"],len(z));self.assertEqual(p["manifestSha256"],sha(m))
        with zipfile.ZipFile(io.BytesIO(z)) as archive:
            self.assertEqual(archive.namelist(),["manifest.json",ENTRYPOINT]);self.assertEqual(archive.read("manifest.json"),m);self.assertEqual(archive.read(ENTRYPOINT),data)
            self.assertTrue(all(not info.is_dir() and info.create_system==0 and info.external_attr==0x20 for info in archive.infolist()))

    def test_invalid_versions_and_fixture_type_rejected(self):
        for v in ("../evil","2","1.2.3/evil","1.2.3-Upper","1.2.3\\evil",None,""):
            with self.assertRaises(ValueError):make_candidate_bytes(v,b"x")
        for b in (b"",None,"text",bytearray(b"x")):
            with self.assertRaises(ValueError):make_candidate_bytes("0.1.0-candidate",b)

    def test_real_builder_requires_exact_local_tool_and_explicit_version_before_reads_or_writes(self):
        with patch("package_candidate.installed_tooling",return_value={"windowsX64":True,"pythonVersion":"3.14.4","pyinstallerVersion":None}),patch("package_candidate.freeze_sources") as freeze:
            with self.assertRaises(BuildBlocked):build_candidate("0.1.0-candidate","6.22.3")
            with self.assertRaises(BuildBlocked):build_candidate("../outside","6.22.3")
            freeze.assert_not_called()
        with patch("package_candidate.installed_tooling",return_value={"windowsX64":True,"pythonVersion":"3.14.4","pyinstallerVersion":"6.22.2"}),patch("package_candidate.freeze_sources") as freeze:
            with self.assertRaises(BuildBlocked):build_candidate("0.1.0-candidate","6.22.3")
            freeze.assert_not_called()

    def test_pe_architecture_gate(self):
        self.assertFalse(is_windows_x64_pe(b"fake exe"))
        # In-memory PE header fixture only. Never executed/written as binary.
        pe=bytearray(128);pe[:2]=b"MZ";pe[0x3c:0x40]=(64).to_bytes(4,"little");pe[64:68]=b"PE\0\0";pe[68:70]=(0x8664).to_bytes(2,"little");pe[86:88]=(2).to_bytes(2,"little");pe[88:90]=(0x20B).to_bytes(2,"little")
        self.assertTrue(is_windows_x64_pe(bytes(pe)))
        pe[68:70]=(0x14c).to_bytes(2,"little");self.assertFalse(is_windows_x64_pe(bytes(pe)))
        pe[68:70]=(0x8664).to_bytes(2,"little");pe[86:88]=(0x2002).to_bytes(2,"little");self.assertFalse(is_windows_x64_pe(bytes(pe)))

    def test_self_test_counts_fail_closed_for_zero_failure_missing_summary_or_partial(self):
        def result(status,stderr):return subprocess.CompletedProcess([],status,b"",stderr)
        self.assertEqual(verified_test_count(result(0,b"Ran 76 tests in 0.1s\n\nOK\n")),76)
        for report in (result(0,b"Ran 0 tests in 0.1s\n\nOK\n"),result(0,b"OK\n"),result(0,b"Ran 75 tests in 0.1s\n\nOK\n"),result(1,b"Ran 76 tests in 0.1s\nFAIL\n"),result(0,b"Ran 76 tests in 0.1s\n"),result(0,b"Ran 76 tests in 0.1s\nRan 76 tests in 0.2s\nOK\n")):
            with self.assertRaises(BuildBlocked):verified_test_count(report)

    @unittest.skipUnless(shutil.which("node"),"Node runtime not available for cross-language fixture")
    def test_actual_node_validator_accepts_exact_candidate_fixture_only(self):
        m,z,p=make_candidate_bytes("0.1.0-candidate",b"synthetic-cross-language fixture")
        repo=Path(__file__).absolute().parents[2]
        code="""const fs=require('node:fs');const v=require(process.argv[1]);const x=JSON.parse(fs.readFileSync(0,'utf8')); const archive=Buffer.from(x.archive,'hex'),manifestBytes=Buffer.from(x.manifest,'hex'); const request={moduleId:x.pin.moduleId,version:x.pin.version,platform:x.pin.platform}; const result=v.verifyManagedDeviceModuleBundle({request,release:x.pin,archive,manifestBytes});if(!result.ok)process.exit(2);archive[0]^=1;if(v.verifyManagedDeviceModuleBundle({request,release:x.pin,archive,manifestBytes}).ok)process.exit(3);"""
        result=subprocess.run([shutil.which("node"),"-e",code,str(repo/"main/device-module-29.js")],input=json.dumps({"manifest":m.hex(),"archive":z.hex(),"pin":p}).encode("ascii"),stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=15,check=False)
        self.assertEqual(result.returncode,0,result.stderr)


if __name__=="__main__":unittest.main()
