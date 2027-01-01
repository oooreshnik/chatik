'use strict'
// Reviewed exact local DEV candidate from 6136d8a and its native helper.
// This catalog is main-owned; never accepts a downloaded manifest as a pin.
const pinned={
  "trustedRelease": {
    "moduleId": "chatik-bridge",
    "version": "0.2.0-candidate",
    "platform": "win32-x64",
    "protocol": "chatik-v10/1",
    "archiveSha256": "b7c1d371592b57c186620666e6481d1707bafdfc381b5040cd5bf2cf55442f6e",
    "archiveBytes": 9783104,
    "manifestSha256": "d40240d45cf12c5728df3a5f599a6d9a7d79f7c343ed34c87934d40291407828"
  },
  "executableSha256": "295e0bf119afee23950f898709184eea495f10707aca23e49e705dc05b51bc1c",
  "executableBytes": 9782415,
  "helperSha256": "76498c5c28370e288ae27099a8e1eb88e41423799ed1c8f2669dd32a9996077e",
  "helperBytes": 53760,
  "providerPin": "c9b205786ef250bfa2029d88e0a70acd1953fd2b1e0916d51b1daecf5f679be8"
}
Object.freeze(pinned.trustedRelease);module.exports=Object.freeze(pinned)
