<p align="center">
  <img src="docs/images/fr/banner.svg" alt="Pare-DSH — l'enquête disque par IA de Pare dans DeepSeek Harness" width="100%">
</p>

<p align="center">
  <a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ja.md">日本語</a> · <b>Français</b> · <a href="README.de.md">Deutsch</a>
</p>

<p align="center">
  <img alt="npm" src="https://img.shields.io/npm/v/@drag0nm/pare-dsh?style=flat-square&color=3a3a3a&labelColor=1b1b1b">
  <img alt="DeepSeek Harness" src="https://img.shields.io/badge/DeepSeek%20Harness-0.4.0--rc.2-3a3a3a?style=flat-square&labelColor=1b1b1b">
  <img alt="Pare core" src="https://img.shields.io/badge/Pare%20core-0.4.2-3a3a3a?style=flat-square&labelColor=1b1b1b">
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows-3a3a3a?style=flat-square&labelColor=1b1b1b">
  <img alt="License" src="https://img.shields.io/badge/license-MIT-3a3a3a?style=flat-square&labelColor=1b1b1b">
</p>

# Pare-DSH

Laisser un agent de terminal exécuter des commandes shell arbitraires pour libérer de l'espace disque est trop risqué, et parcourir à la main des répertoires gonflés prend trop de temps. Pare-DSH intègre les outils d'enquête disque en lecture seule de [Pare](https://github.com/DRAG0NM/Pare) et son nettoyage par quarantaine réversible dans DeepSeek Harness (DSH), en exigeant votre approbation explicite à usage unique dans DSH avant tout déplacement de fichier ou lecture de contenu sensible.

<p align="center">
  <img src="docs/images/en/demo.gif" alt="Une session DSH : analyse, enquête, approbation et rapport de nettoyage" width="100%">
</p>
<p align="center"><sub>Enregistré dans une vraie session DSH, sur un dossier de démonstration. L'interface de DSH n'existe qu'en anglais et en chinois : les captures montrent donc l'interface en anglais.</sub></p>

## Fonctionnalités

- **Enquête en lecture seule dans DSH.** Démarre un processus local `pare serve` (`pare.serve/1` via stdio) et expose les outils de Pare : analyse en lecture seule, inspection d'en-têtes et de texte de fichiers, programmes installés, processus et diagnostics système.
- **Approbation `allowed-once` à usage unique.** `pare_execute`, `pare_undo`, `pare_purge` et `pare_read_sensitive` s'arrêtent tous à l'invite d'approbation de DSH et échouent en mode sécurisé en cas de refus, d'annulation ou d'expiration.
- **Plans de nettoyage infalsifiables.** Les invites d'approbation sont générées à partir du plan enregistré par le plugin — jamais à partir de la description libre du modèle — et les identifiants de nettoyage expirent au bout de 30 minutes et ne s'exécutent qu'une fois.
- **Quarantaine réversible.** Les fichiers nettoyés vont dans une quarantaine sur le même volume au lieu d'être supprimés définitivement, et peuvent être restaurés lot par lot via `pare_undo`.
- **Vérification du cœur épinglé.** Télécharge et vérifie automatiquement par SHA-256 le cœur `pare-0.4.2` épinglé (`pare-0.4.2-win-x64.exe`) pour chaque utilisateur, en revérifiant le hachage avant chaque lancement.

## Installation

```powershell
dsh plugin --profile web add @drag0nm/pare-dsh
```

Redémarrez le profil (par exemple `dsh web`). Aucune configuration n'est nécessaire. Au premier démarrage, le plugin télécharge le cœur Pare épinglé et le vérifie (voir [Configuration](#configuration)).

## En détail

<table>
  <tr>
    <td width="50%"><img src="docs/images/en/approval.png" alt="Invite d'approbation DSH listant les fichiers exacts"><br><sub><b>Approbation</b> — l'invite liste les fichiers exacts avant tout déplacement.</sub></td>
    <td width="50%"><img src="docs/images/en/result.png" alt="Rapport de l'agent après le nettoyage"><br><sub><b>Résultat</b> — le rapport de l'agent après le nettoyage, avec ce qui a été conservé et pourquoi.</sub></td>
  </tr>
</table>

## Outils

Le plugin lance un processus `pare serve` persistant (protocole `pare.serve/1`, JSON délimité par lignes via l'entrée et la sortie standard) et enregistre les outils suivants. L'index de l'analyse est conservé dans ce processus : lancez donc `pare_scan` avant les outils d'enquête.

| Outil | Rôle | Approbation |
|---|---|:---:|
| `pare_scan` | Analyse en lecture seule d'un lecteur ou d'un dossier ; conserve l'index dans le processus du cœur | Non |
| `pare_scan_overview`, `pare_list_dir`, `pare_find_large_files`, `pare_same_size_files`, `pare_breakdown`, `pare_file_head`, `pare_read_text`, `pare_path_info`, `pare_installed_programs`, `pare_running_processes`, `pare_run_diagnostic` | Outils d'enquête en lecture seule fournis par le cœur. La liste est demandée au cœur au démarrage (`hello`) et suit la version du cœur | Non |
| `pare_read_sensitive` | Lit les fichiers que Pare marque comme sensibles (clés, `.env`, données de connexion du navigateur, magasins d'identifiants) | Oui, à chaque fois |
| `pare_prepare_cleanup` | Enregistre les chemins à mettre en quarantaine et les modèles d'action pris en charge, et renvoie un identifiant de nettoyage. Rien ne change encore | Non |
| `pare_execute` | Exécute un nettoyage préparé, à partir de son identifiant | Oui |
| `pare_list_quarantine` | Liste les lots en quarantaine sur les lecteurs locaux et leur contenu | Non |
| `pare_undo` | Restaure un lot de quarantaine à son emplacement d'origine, sans jamais écraser un fichier qui occupe désormais le chemin d'origine | Oui |
| `pare_purge` | Supprime définitivement un lot de quarantaine pour libérer de l'espace ; irréversible | Oui |

Le plugin n'offre aucune commande shell brute. L'outil bash intégré à DSH a sa propre approbation.

## Approbation et sécurité

Le plugin écoute `tools/pre-execute` de DSH et répond `{kind: 'ask'}` pour `pare_execute`, `pare_undo`, `pare_purge` et `pare_read_sensitive`. DSH vous interroge via son propre service d'approbation. Seul un `allowed-once` à usage unique laisse passer l'appel ; si vous refusez, annulez, ou si personne n'est disponible pour répondre, l'appel est refusé (échec sécurisé). Chaque question est consignée dans le journal d'audit de la session.

- L'invite d'approbation de `pare_execute` est construite à partir du plan enregistré par le plugin et liste les chemins exacts, les exigences de privilèges administrateur et les commandes de modèle. Elle ne reprend pas la description du modèle d'IA.
- Les identifiants de nettoyage inconnus, expirés (y compris à la limite exacte d'expiration) ou antérieurs à une nouvelle analyse sont refusés sans poser de question. Un identifiant de nettoyage ne peut être exécuté qu'une seule fois.
- Annuler un appel en cours arrête le processus du cœur ; l'appel suivant en démarre un nouveau, et `pare_scan` doit être relancé. Une sortie anormale du cœur (JSON invalide) ou un résumé de stderr est signalé immédiatement comme une erreur, au lieu d'attendre silencieusement le délai d'expiration.

Le cœur applique ses propres vérifications, indépendamment de l'hôte :

- Les emplacements protégés sont toujours refusés.
- Chaque élément porte des preuves produites par `BuildSelected`.
- Avant de déplacer chaque fichier, l'exécuteur revérifie son identité, s'il a changé et s'il est en cours d'utilisation.
- Les modèles d'action sont validés, le digest de l'aperçu doit correspondre, et un aperçu expire au bout de 30 minutes.
- L'aperçu est marqué comme utilisé avant le début de l'exécution.
- `undo` et `purge` n'acceptent que des manifestes situés dans la quarantaine de Pare.

Confidentialité : les outils d'enquête renvoient chemins et noms de fichiers au modèle (et à son fournisseur). Le contenu des fichiers sensibles exige votre approbation à chaque lecture. Voir [SECURITY.md](SECURITY.md) pour la politique de sécurité complète et le processus de signalement des vulnérabilités.

## Configuration

| Option / variable d'environnement | Valeur par défaut | Rôle |
|---|---|---|
| `parePath` (option du plugin) | `process.env.PARE_CORE_PATH ?? ''` | Chemin d'un binaire `pare.exe` personnalisé (ignore la vérification du hachage ; contrôle uniquement le protocole) |
| `PARE_CORE_PATH` (variable d'environnement) | `""` | Variable de repli pour `parePath` pendant le développement local du cœur |
| `timeoutMs` (option du plugin) | `600000` | Délai d'expiration par appel, en millisecondes (10 minutes) |

Pour développer avec un cœur compilé localement (`go build -o pare.exe ./cmd/pare`) :

```powershell
$env:PARE_CORE_PATH = "D:\path\to\pare.exe"
dsh web
```

### Le cœur épinglé

L'entrée `pareCore` de `package.json` épingle le cœur utilisé par cette version du plugin : la version 0.4.2, l'URL de téléchargement (l'élément `pare-0.4.2-win-x64.exe` de la version `v0.4.2` de `DRAG0NM/Pare` sur GitHub) et son SHA-256, `7405a7bdc41c72451c88afc1c336d28b65a5dcdabbdf669d54b8a0b3119df37d`.

Quand ni `parePath` ni `PARE_CORE_PATH` ne sont définis :

- Le plugin utilise `%LOCALAPPDATA%\Pare\core\pare-0.4.2.exe`, stocké par utilisateur en dehors du dossier du plugin, de sorte qu'une réinstallation ou une mise à jour du plugin ne le perd pas. Si le fichier est absent, il est téléchargé depuis l'URL épinglée : d'abord avec `curl.exe` de System32 (qui respecte `HTTPS_PROXY`), puis, en cas d'échec, avec `Invoke-WebRequest` de PowerShell (qui utilise le proxy système de Windows).
- Le SHA-256 est vérifié après le téléchargement. Le fichier n'est conservé que s'il correspond ; un téléchargement qui ne correspond pas est supprimé.
- Le hachage est de nouveau vérifié à chaque démarrage et avant chaque lancement du processus du cœur. Si le fichier a été modifié, le plugin refuse de s'exécuter (il ne le remplace jamais automatiquement) et le message d'erreur indique de supprimer le fichier pour qu'il soit retéléchargé.
- La version renvoyée par `hello` doit être égale à la version épinglée ; sinon le plugin la refuse et n'enregistre aucun outil d'enquête.
- Sur certaines machines, `AppData\Local` est chiffré par EFS et un renommage dans le même dossier est rejeté (EXDEV), ou bien un antivirus retient brièvement le fichier. Le plugin réessaie pendant quelques secondes, puis se rabat sur une copie suivie de la suppression du fichier temporaire ; le fichier final doit passer la même vérification de hachage. Si un autre processus a déjà placé une copie vérifiée, le plugin la réutilise au lieu de l'écraser.

Pour les machines hors ligne, placez le même fichier (SHA-256 identique) dans `%LOCALAPPDATA%\Pare\core\pare-0.4.2.exe`, ou définissez `parePath`.

## Prérequis

- Windows.
- DeepSeek Harness `0.4.0-rc.2` (Cordis `4.3.0`, Schemastery `3.21.0`) ou `0.3.0-rc.4` (Cordis `4.2.1`, Schemastery `3.20.1`). Harness est encore une préversion pour développeurs et ses interfaces peuvent changer de façon incompatible ; Pare-DSH épingle la version de la dépendance peer sur les interfaces d'outils avec lesquelles il a été vérifié (`engines.dsh: ">=0.3.0-rc.4 <0.3.1-0 || 0.4.0-rc.2"`), il faut donc retester avant toute mise à niveau. Pour DSH `0.2.2-rc.5`, utilisez `@drag0nm/pare-dsh@0.3.3`.
- Node.js `^24.22.3 || >=26.13.1` (exigence de DSH lui-même).
- Un accès à GitHub au premier démarrage, pour télécharger le cœur épinglé.

## Compiler depuis les sources

```powershell
pnpm install
pnpm check
dsh plugin --profile web add .
```

Vérifié par rapport aux contrats d'outils et d'approbation de DSH `0.4.0-rc.2` (`dsh-tools`, `dsh-user-approval`, `cordis` `4.3.0`, `schemastery` `3.21.0`, tout en conservant la compatibilité `0.3.0-rc.4`) et à la réponse `hello` de `pare-0.4.2-win-x64.exe` sur l'ensemble des 18 outils enregistrés. Le parcours d'approbation interactif (refus, autorisation, annulation, purge) a été vérifié au préalable de bout en bout sur DSH `0.2.2-rc.5` (`@drag0nm/pare-dsh@0.3.3`) ; `0.4.0-rc.2` continue de s'appuyer sur l'autorisation `allowed-once` unique de l'hôte.

## Licence

MIT, voir [LICENSE](LICENSE). Les notes sur les dépendances se trouvent dans [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Le cœur est [Pare](https://github.com/DRAG0NM/Pare), également sous licence MIT.

## Ressources officielles de DSH

- [Official Harness repository and release status](https://github.com/deepseek-ai/deepseek-harness)
- [Official first-plugin guide](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/index.md)
- [Official tool authoring guide](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/tool.md)
- [Official plugin packaging guide](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.md)

## Autres projets de DRAG0NM

- [Bridge-DSH](https://github.com/DRAG0NM/Bridge-DSH) — Panneau de contrôle de délégation visuel et pont MCP à certificat TLS épinglé pour DeepSeek Harness (Web et bureau).
- [Protean-DSH](https://github.com/DRAG0NM/Protean-DSH) — La conception de circuits comme données : schéma, netlist et moteur ERC réunis pour offrir aux agents DeepSeek Harness un flux EDA natif.
- [Matlab-DSH](https://github.com/DRAG0NM/Matlab-DSH) — Exécuter MATLAB / GNU Octave en local depuis DeepSeek Harness, ou piloter une session MATLAB Online déjà connectée.
- [astro-theme-interleaf](https://github.com/DRAG0NM/astro-theme-interleaf) — Thème de blog Astro multilingue pensé pour une lecture calme, une typographie soignée et une esthétique japonaise discrète.
- [Pare](https://github.com/DRAG0NM/Pare) — Enquêteur disque IA autonome pour Windows, en version bureau et CLI, avec des plans de nettoyage révisables et une quarantaine réversible.
- [heartwork](https://github.com/DRAG0NM/heartwork) — Canevas de santé local-first mesuré à votre propre référence, avec un coach IA conditionné par les preuves.
- [SiteMind](https://github.com/DRAG0NM/SiteMind) — Multi-agent cognitif pour les actifs immobiliers qui transforme manuels, procédures, tarifs et bons de travail en décisions traçables.
