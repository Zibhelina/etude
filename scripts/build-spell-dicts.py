#!/usr/bin/env python3
"""Reproducible offline dictionary pack generator for Etude spellcheck.

Builds verified, Hunspell-cleaned, frequency-ranked `.dict` packs (gzip-9,
deterministic mtime=0) for all 14 non-CJK Etude locales, plus `manifest.json`
(including the 4 CJK `ime` locales) and `LICENSES.md`.

Requirements:
  - `hunspell` CLI on PATH (tested with Hunspell 1.7.5)
  - Python 3.10+ with `wordfreq` installed (e.g. inside a temporary venv)
  - Network access on first run to fetch pinned upstream dictionaries into
    `--cache-dir` (subsequent runs reuse the cached downloads)

Usage:
  python3 scripts/build-spell-dicts.py --cache-dir /tmp/etude-dict-build
  python3 scripts/build-spell-dicts.py --verify
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import importlib.metadata
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import unicodedata
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUT_DIR = REPO_ROOT / "web" / "public" / "dicts" / "v1"
DEFAULT_CACHE_DIR = Path(tempfile.gettempdir()) / "etude-dict-build"

# Pinned LibreOffice dictionaries commit for reproducible id_ID and hi_IN fetches.
LIBREOFFICE_COMMIT = "79195b017e6d70151337856c59e7d13d311d6630"
LIBREOFFICE_RAW = (
    f"https://raw.githubusercontent.com/LibreOffice/dictionaries/{LIBREOFFICE_COMMIT}"
)

IME_LOCALES = ("ja", "ko", "zh-CN", "zh-TW")

# Forbidden license markers (GPL-2.0-only is incompatible with AGPL-3.0).
FORBIDDEN_SPDX = {"GPL-2.0-only", "GPL-2.0"}


@dataclass(frozen=True)
class LocaleSpec:
    locale: str
    wf_lang: str
    mode: str
    target_words: int
    source_kind: str  # "npm-hunspell" | "npm-cspell-trie" | "libreoffice-hunspell"
    source_name: str
    source_version: str
    source_url: str
    upstream_label: str
    license_spdx: str
    license_note: str
    candidate_limit: int = 120_000
    allow_apostrophe: bool = False
    script: str = "latin"  # "latin" | "ascii" | "ru" | "uk" | "hi"
    title_case_nouns: bool = False
    german_eszett: bool = False
    turkish_case: bool = False
    zipf_diff_drop: float | None = None
    cspell_trie_member: str = ""
    lo_dir: str = ""
    lo_stem: str = ""
    ensure_words: tuple[str, ...] = field(default_factory=tuple)
    exclude_words: frozenset[str] = field(default_factory=frozenset)
    protect_plain: frozenset[str] = field(default_factory=frozenset)
    contractions: tuple[tuple[str, str], ...] = field(default_factory=tuple)
    phrases: tuple[tuple[str, str], ...] = field(default_factory=tuple)
    typos: tuple[tuple[str, str], ...] = field(default_factory=tuple)
    homographs: tuple[tuple[str, str, str], ...] = field(default_factory=tuple)


# ---------------------------------------------------------------------------
# Curated per-locale word overrides, contractions, phrases, typos, homographs
# ---------------------------------------------------------------------------

EN_CONTRACTIONS: tuple[tuple[str, str], ...] = (
    ("aint", "ain't"),
    ("arent", "aren't"),
    ("cant", "can't"),
    ("couldnt", "couldn't"),
    ("didnt", "didn't"),
    ("doesnt", "doesn't"),
    ("dont", "don't"),
    ("hadnt", "hadn't"),
    ("hasnt", "hasn't"),
    ("havent", "haven't"),
    ("heres", "here's"),
    ("im", "I'm"),
    ("isnt", "isn't"),
    ("ive", "I've"),
    ("mustnt", "mustn't"),
    ("neednt", "needn't"),
    ("oclock", "o'clock"),
    ("shouldnt", "shouldn't"),
    ("thats", "that's"),
    ("theres", "there's"),
    ("theyd", "they'd"),
    ("theyll", "they'll"),
    ("theyre", "they're"),
    ("theyve", "they've"),
    ("wasnt", "wasn't"),
    ("werent", "weren't"),
    ("weve", "we've"),
    ("whats", "what's"),
    ("wheres", "where's"),
    ("whos", "who's"),
    ("wont", "won't"),
    ("wouldnt", "wouldn't"),
    ("yall", "y'all"),
    ("youd", "you'd"),
    ("youll", "you'll"),
    ("youre", "you're"),
    ("youve", "you've"),
)

EN_ENSURE_WORDS: tuple[str, ...] = (
    # Standard contractions (kept intact even though en_US .aff omits ' from WORDCHARS)
    "don't", "doesn't", "didn't", "can't", "won't", "isn't", "aren't",
    "wasn't", "weren't", "haven't", "hasn't", "hadn't", "wouldn't",
    "couldn't", "shouldn't", "mustn't", "needn't", "ain't",
    "that's", "what's", "there's", "here's", "where's", "when's", "why's",
    "how's", "who's", "it's", "he's", "she's", "let's",
    "you're", "they're", "we're",
    "we've", "you've", "they've", "who've",
    "I'm", "I've", "I'll", "I'd",
    "you'll", "they'll", "we'll", "he'll", "she'll", "it'll", "that'll",
    "you'd", "they'd", "we'd", "he'd", "she'd",
    "y'all", "o'clock", "ma'am", "misspell",
    # Proper calendar / language words
    "English", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday",
    "Saturday", "Sunday", "January", "February", "March", "April",
    "June", "July", "August", "September", "October", "November", "December",
)

EN_EXCLUDE_WORDS: frozenset[str] = frozenset({
    # Un-apostrophized contraction forms (including archaic nouns cant/wont)
    "dont", "doesnt", "didnt", "cant", "wont", "isnt", "arent",
    "wasnt", "werent", "havent", "hasnt", "hadnt", "wouldnt",
    "couldnt", "shouldnt", "mustnt", "neednt", "aint",
    "thats", "whats", "theres", "heres", "wheres",
    "youre", "theyre", "weve", "youve", "theyve",
    "ive", "im", "youll", "theyll", "youd", "theyd",
    "yall", "oclock", "hes", "shes", "whos",
    # Archaic / obscure collisions with top typos
    "teh", "hte", "adn", "nad", "taht", "thsi", "wiht", "wtih",
    "wich", "thier", "wierd", "untill", "calender", "wether",
})

EN_TYPOS: tuple[tuple[str, str], ...] = (
    ("accomodate", "accommodate"),
    ("acheive", "achieve"),
    ("adn", "and"),
    ("adress", "address"),
    ("alwyas", "always"),
    ("apparantly", "apparently"),
    ("arguement", "argument"),
    ("beacuse", "because"),
    ("becasue", "because"),
    ("becuase", "because"),
    ("begining", "beginning"),
    ("beleive", "believe"),
    ("buisness", "business"),
    ("buton", "button"),
    ("calender", "calendar"),
    ("catagory", "category"),
    ("ceate", "create"),
    ("chagne", "change"),
    ("changse", "changes"),
    ("clikcing", "clicking"),
    ("clsoe", "close"),
    ("commitee", "committee"),
    ("completly", "completely"),
    ("compoent", "component"),
    ("componet", "component"),
    ("concious", "conscious"),
    ("corection", "correction"),
    ("correcton", "correction"),
    ("craete", "create"),
    ("curiousity", "curiosity"),
    ("decison", "decision"),
    ("definately", "definitely"),
    ("definitly", "definitely"),
    ("delte", "delete"),
    ("desribe", "describe"),
    ("diferent", "different"),
    ("diffrent", "different"),
    ("disapear", "disappear"),
    ("disapoint", "disappoint"),
    ("documnet", "document"),
    ("embarass", "embarrass"),
    ("enviroment", "environment"),
    ("existance", "existence"),
    ("explaination", "explanation"),
    ("exprot", "export"),
    ("familar", "familiar"),
    ("finaly", "finally"),
    ("foldre", "folder"),
    ("foriegn", "foreign"),
    ("fourty", "forty"),
    ("foward", "forward"),
    ("freind", "friend"),
    ("funtion", "function"),
    ("gaurd", "guard"),
    ("goverment", "government"),
    ("grammer", "grammar"),
    ("happend", "happened"),
    ("hdie", "hide"),
    ("heigth", "height"),
    ("hte", "the"),
    ("htis", "this"),
    ("immediatly", "immediately"),
    ("improt", "import"),
    ("independant", "independent"),
    ("intresting", "interesting"),
    ("keybord", "keyboard"),
    ("knowlege", "knowledge"),
    ("langauge", "language"),
    ("languge", "language"),
    ("lenght", "length"),
    ("libary", "library"),
    ("lisence", "license"),
    ("maintainance", "maintenance"),
    ("managment", "management"),
    ("mesage", "message"),
    ("messge", "message"),
    ("millenium", "millennium"),
    ("miniscule", "minuscule"),
    ("mispell", "misspell"),
    ("nad", "and"),
    ("neccessary", "necessary"),
    ("necesary", "necessary"),
    ("nevver", "never"),
    ("noticable", "noticeable"),
    ("occassion", "occasion"),
    ("occured", "occurred"),
    ("occurence", "occurrence"),
    ("omision", "omission"),
    ("opne", "open"),
    ("orignal", "original"),
    ("paramter", "parameter"),
    ("parrallel", "parallel"),
    ("particulary", "particularly"),
    ("peice", "piece"),
    ("percieve", "perceive"),
    ("perfomance", "performance"),
    ("permanant", "permanent"),
    ("persistant", "persistent"),
    ("posession", "possession"),
    ("preceed", "precede"),
    ("presance", "presence"),
    ("privelege", "privilege"),
    ("probaly", "probably"),
    ("probly", "probably"),
    ("proccess", "process"),
    ("profesional", "professional"),
    ("progam", "program"),
    ("promiss", "promise"),
    ("pronounciation", "pronunciation"),
    ("publically", "publicly"),
    ("realy", "really"),
    ("recieve", "receive"),
    ("recieved", "received"),
    ("recieving", "receiving"),
    ("recomend", "recommend"),
    ("refered", "referred"),
    ("refrence", "reference"),
    ("relevent", "relevant"),
    ("rember", "remember"),
    ("remeber", "remember"),
    ("renmae", "rename"),
    ("repitition", "repetition"),
    ("resistence", "resistance"),
    ("responsability", "responsibility"),
    ("restaraunt", "restaurant"),
    ("retrun", "return"),
    ("rythm", "rhythm"),
    ("schedual", "schedule"),
    ("screne", "screen"),
    ("scroling", "scrolling"),
    ("sensative", "sensitive"),
    ("sentance", "sentence"),
    ("seperate", "separate"),
    ("seperated", "separated"),
    ("shwo", "show"),
    ("sidebra", "sidebar"),
    ("similiar", "similar"),
    ("sincerly", "sincerely"),
    ("speach", "speech"),
    ("speling", "spelling"),
    ("strenght", "strength"),
    ("succesful", "successful"),
    ("sucess", "success"),
    ("sucessful", "successful"),
    ("sugestion", "suggestion"),
    ("suggstion", "suggestion"),
    ("suprise", "surprise"),
    ("svae", "save"),
    ("taht", "that"),
    ("tath", "that"),
    ("teh", "the"),
    ("temperture", "temperature"),
    ("tendancy", "tendency"),
    ("thier", "their"),
    ("threshhold", "threshold"),
    ("thsi", "this"),
    ("titel", "title"),
    ("tommorow", "tomorrow"),
    ("tomorow", "tomorrow"),
    ("tounge", "tongue"),
    ("truely", "truly"),
    ("udate", "update"),
    ("unfortunatly", "unfortunately"),
    ("unnecesary", "unnecessary"),
    ("untill", "until"),
    ("upadte", "update"),
    ("usefull", "useful"),
    ("vaccum", "vacuum"),
    ("variabel", "variable"),
    ("varible", "variable"),
    ("visable", "visible"),
    ("waht", "what"),
    ("wether", "whether"),
    ("whcih", "which"),
    ("whne", "when"),
    ("whre", "where"),
    ("wich", "which"),
    ("widht", "width"),
    ("wierd", "weird"),
    ("wiht", "with"),
    ("windwo", "window"),
    ("writting", "writing"),
    ("wtih", "with"),
)

PT_BR_ENSURE_WORDS: tuple[str, ...] = (
    "acentuação", "cabeçalho", "renderização", "rasterização",
    "otimização", "configuração", "implementação", "sincronização",
    "tá", "tô", "né", "pra", "pro", "pô", "pé", "há", "já", "só", "lá", "até",
    "página", "páginas", "código", "códigos", "vídeo", "vídeos", "áudio",
    "não", "você", "vocês", "também", "então", "porém", "além", "através",
    "Brasil", "com", "certeza", "repente", "exceção", "algoritmo",
    "possível", "impossível", "necessário", "difícil", "fácil", "privilégio",
    "mortadela",
)

PT_BR_EXCLUDE_WORDS: frozenset[str] = frozenset({
    # Unaccented typos / homograph keys that must not appear as plain words
    "nao", "voce", "voces", "tambem", "acentuacao", "cabecalho", "codigo",
    "codigos", "pagina", "paginas", "video", "videos", "audio", "audios",
    "ta", "to", "ne", "eh", "ja", "so", "la", "ate", "pe", "po", "ha",
    "sera", "tera", "fara", "porem", "historia", "historias", "memoria",
    "memorias", "titulo", "titulos", "capitulo", "capitulos", "inicio",
    "ultimo", "ultimos", "ultima", "ultimas", "unico", "unica", "musica",
    "musicas", "numero", "numeros", "proposito", "propositos", "negocio",
    "negocios", "nivel", "niveis", "possivel", "dificil", "facil",
    "camera", "cameras", "area", "areas",
    # European Portuguese (pt-PT) spellings absent from standard pt-BR
    "facto", "factos", "óptimo", "óptima", "óptimos", "óptimas",
    "acção", "acções", "directo", "directa", "directos", "directas",
    "directamente", "exacto", "exacta", "exactos", "exactas", "exactamente",
    "objecto", "objectos", "objectivo", "objectivos", "projecto", "projectos",
    "activo", "activa", "activos", "activas", "actual", "actuais",
    "actualmente", "efectivo", "efectiva", "efectivamente", "adopção",
    "adoptar", "contacto", "contactos", "contactar", "secção", "secções",
    "selecção", "selecções", "direcção", "protecção", "colecção",
    "excepção", "excepções", "correcção", "eléctrico", "eléctrica",
    "eléctricos", "eléctricas", "electrónico", "electrónica", "eletrónico",
    "eletrónica", "tecto", "tectos", "sector", "sectores", "actor",
    "actores", "actriz", "director", "directora", "redactor", "inspector",
    "factor", "factores", "vector", "vectores", "bebé", "bebés",
    "económico", "económica", "académico", "académica", "ténis", "génio",
    "género", "fenómeno", "prémio", "prémios", "bónus", "cómico", "crónica",
    "demónio", "estómago", "harmónico", "irónico", "milénio", "oxigénio",
    "património", "polémico", "polémica", "sónico", "vómito", "anónimo",
    "autónomo", "sinónimo", "homónimo", "cénico", "escénico", "fémur",
    "sénior", "antónio",
    # Pre-2009 Orthographic Agreement obsolete accents / trema
    "pára", "pêlo", "pêlos", "pêra", "pólo", "pólos", "vôo", "vôos",
    "lêem", "vêem", "dêem", "crêem", "idéia", "idéias", "assembléia",
    "platéia", "européia", "estréia", "coréia", "jóia", "jóias", "bóia",
    "apóia", "heróico", "paranóia", "lingüiça", "freqüente", "freqüência",
    "seqüência", "conseqüência", "cinqüenta", "tranqüilo", "agüentar",
    "bilíngüe", "pingüim",
})

PT_BR_PROTECT_PLAIN: frozenset[str] = frozenset({
    "analise", "esta", "pais", "pode", "pelo", "para", "por", "faca",
    "duvida", "critica", "pratica", "fabrica", "publico", "publica",
    "copia", "secretaria", "sabia", "media", "bebe", "manha", "como",
    "sede", "cor", "fora", "toda", "bola", "cola", "cara", "maio",
})

PT_BR_TYPOS: tuple[tuple[str, str], ...] = (
    ("advinhar", "adivinhar"),
    ("agroa", "agora"),
    ("algoritimo", "algoritmo"),
    ("arquvio", "arquivo"),
    ("beneficiente", "beneficente"),
    ("cabelereiro", "cabeleireiro"),
    ("cmo", "como"),
    ("concerteza", "com certeza"),
    ("conserteza", "com certeza"),
    ("derrepente", "de repente"),
    ("dificl", "difícil"),
    ("eh", "é"),
    ("esteje", "esteja"),
    ("excessao", "exceção"),
    ("facl", "fácil"),
    ("fzer", "fazer"),
    ("impecilho", "empecilho"),
    ("imposivel", "impossível"),
    ("menas", "menos"),
    ("mendingo", "mendigo"),
    ("mortandela", "mortadela"),
    ("naum", "não"),
    ("necesario", "necessário"),
    ("obrgado", "obrigado"),
    ("obrigdo", "obrigado"),
    ("poblema", "problema"),
    ("poruqe", "porque"),
    ("posivel", "possível"),
    ("previlegio", "privilégio"),
    ("probelma", "problema"),
    ("problmea", "problema"),
    ("qeu", "que"),
    ("qunado", "quando"),
    ("reinvindicar", "reivindicar"),
    ("seje", "seja"),
    ("sombrancelha", "sobrancelha"),
    ("tambme", "também"),
)

PT_BR_HOMOGRAPHS: tuple[tuple[str, str, str], ...] = (
    (
        "e",
        "é",
        "isso,esse,essa,isto,ele,ela,nao,não,ja,já,qual,quem,onde,aqui,ali,"
        "tudo,nada,que,tambem,também,ainda,sempre,nunca,hoje,agora,assim",
    ),
    (
        "esta",
        "está",
        "nao,não,ja,já,ainda,ele,ela,voce,você,tudo,como,onde,quem,que,"
        "aqui,ali,isso,agora,tambem,também,sempre,nunca,hoje",
    ),
    ("ta", "tá", "*"),
    ("to", "tô", "*"),
    ("ja", "já", "*"),
    ("so", "só", "*"),
    ("la", "lá", "*"),
    ("ne", "né", "*"),
    ("ate", "até", "*"),
    ("pe", "pé", "*"),
    ("po", "pô", "*"),
    ("ha", "há", "*"),
)

ES_EXCLUDE_WORDS: frozenset[str] = frozenset({
    # Rare verb inflections shadowing high-frequency multi-word typos
    "aveces", "enserio", "osea",
})

ES_PROTECT_PLAIN: frozenset[str] = frozenset({
    "esta", "si", "mas", "como", "que", "donde", "cuando", "quien", "seria",
    "publico", "publica", "practica", "critica", "fabrica", "copia",
    "secretaria", "sabia", "papa", "mama", "este", "ese", "solo", "aun",
    "de", "el", "tu", "mi", "se", "te", "numero", "pagina", "ultimo",
})

ES_TYPOS: tuple[tuple[str, str], ...] = (
    ("ahroa", "ahora"),
    ("alguen", "alguien"),
    ("atravez", "a través"),
    ("aveces", "a veces"),
    ("cuadno", "cuando"),
    ("desicion", "decisión"),
    ("difernte", "diferente"),
    ("dijistes", "dijiste"),
    ("enserio", "en serio"),
    ("espanyol", "español"),
    ("exelente", "excelente"),
    ("fuistes", "fuiste"),
    ("haci", "así"),
    ("haiga", "haya"),
    ("hiba", "iba"),
    ("hicistes", "hiciste"),
    ("hivan", "iban"),
    ("nesecito", "necesito"),
    ("nesesito", "necesito"),
    ("osea", "o sea"),
    ("poblema", "problema"),
    ("poruqe", "porque"),
    ("probelma", "problema"),
    ("proque", "porque"),
    ("qualquier", "cualquier"),
    ("siemrpe", "siempre"),
    ("tambine", "también"),
    ("tampco", "tampoco"),
    ("vinistes", "viniste"),
)

ES_HOMOGRAPHS: tuple[tuple[str, str, str], ...] = (
    ("si", "sí", "obvio,obviamente,supuesto,claro"),
)

FR_ENSURE_WORDS: tuple[str, ...] = (
    "c'est", "j'ai", "qu'il", "qu'ils", "n'est", "s'est", "l'homme",
    "aujourd'hui", "d'accord", "quelqu'un", "quelqu'une", "jusqu'à",
    "jusqu'au", "jusqu'aux", "jusqu'ici", "lorsqu'il", "puisqu'il",
    "d'ailleurs", "d'abord", "c'était", "c'étaient", "j'avais", "j'étais",
    "n'ai", "n'avait", "s'en", "s'il", "s'ils", "t'inquiète",
    "cœur", "sœur", "œuvre", "œuvres", "œuf", "œufs", "vœu", "vœux",
    "bœuf", "nœud", "nœuds", "œil", "manœuvre", "français", "quelle",
)

FR_CONTRACTIONS: tuple[tuple[str, str], ...] = (
    ("aujourdhui", "aujourd'hui"),
    ("cest", "c'est"),
    ("cetaient", "c'étaient"),
    ("cetait", "c'était"),
    ("dabord", "d'abord"),
    ("daccord", "d'accord"),
    ("dailleurs", "d'ailleurs"),
    ("jai", "j'ai"),
    ("javais", "j'avais"),
    ("jetais", "j'étais"),
    ("jusqua", "jusqu'à"),
    ("jusquau", "jusqu'au"),
    ("jusquaux", "jusqu'aux"),
    ("jusquici", "jusqu'ici"),
    ("lhomme", "l'homme"),
    ("lorsquil", "lorsqu'il"),
    ("nai", "n'ai"),
    ("navait", "n'avait"),
    ("nest", "n'est"),
    ("peutetre", "peut-être"),
    ("puisquil", "puisqu'il"),
    ("quelquun", "quelqu'un"),
    ("quelquune", "quelqu'une"),
    ("quil", "qu'il"),
    ("quils", "qu'ils"),
    ("sen", "s'en"),
    ("sest", "s'est"),
    ("sil", "s'il"),
    ("sils", "s'ils"),
    ("tinquiete", "t'inquiète"),
)

FR_TYPOS: tuple[tuple[str, str], ...] = (
    ("acceuil", "accueil"),
    ("acceuillir", "accueillir"),
    ("addresse", "adresse"),
    ("apparement", "apparemment"),
    ("beacoup", "beaucoup"),
    ("biensur", "bien sûr"),
    ("boeuf", "bœuf"),
    ("coeur", "cœur"),
    ("connection", "connexion"),
    ("developement", "développement"),
    ("difficille", "difficile"),
    ("environement", "environnement"),
    ("evidement", "évidemment"),
    ("exmple", "exemple"),
    ("language", "langage"),
    ("maintenent", "maintenant"),
    ("malgres", "malgré"),
    ("manoeuvre", "manœuvre"),
    ("noeud", "nœud"),
    ("noeuds", "nœuds"),
    ("oeil", "œil"),
    ("oeuf", "œuf"),
    ("oeufs", "œufs"),
    ("oeuvre", "œuvre"),
    ("oeuvres", "œuvres"),
    ("parceque", "parce que"),
    ("problme", "problème"),
    ("soeur", "sœur"),
    ("toujour", "toujours"),
    ("voeu", "vœu"),
    ("voeux", "vœux"),
    ("vraimment", "vraiment"),
)

FR_EXCLUDE_WORDS: frozenset[str] = frozenset({
    # Rare archaic/currency words shadowing common elisions s'en / s'il
    "sen", "sil",
})

FR_PROTECT_PLAIN: frozenset[str] = frozenset({
    "la", "ou", "des", "du", "sur", "mur", "cru", "reforme", "foret",
    "carre", "destine", "lies", "quelle", "modele",
})

DE_ENSURE_WORDS: tuple[str, ...] = (
    "über", "für", "können", "müssen", "möchte", "schön", "groß",
    "große", "großen", "großer", "großes", "Straße", "Straßen",
    "Änderung", "Änderungen", "Möglichkeit", "Möglichkeiten",
    "Übung", "Übungen", "Bücher", "Größe", "natürlich", "ungefähr",
    "zurück", "weiß", "heißt", "außerdem", "schließlich", "schließen",
    "draußen", "Fuß", "Füße", "Spaß", "heiß", "süß", "bloß",
    "Maß", "Maße", "Maßnahme", "Gruß", "Grüße", "Buße", "Floß",
)

DE_TYPOS: tuple[tuple[str, str], ...] = (
    ("agressiv", "aggressiv"),
    ("ausserdem", "außerdem"),
    ("draussen", "draußen"),
    ("eigendlich", "eigentlich"),
    ("funtion", "Funktion"),
    ("fuss", "Fuß"),
    ("garatieren", "garantieren"),
    ("gross", "groß"),
    ("grosse", "große"),
    ("grossen", "großen"),
    ("grosser", "großer"),
    ("grosses", "großes"),
    ("grösse", "Größe"),
    ("heiss", "heiß"),
    ("heisst", "heißt"),
    ("interressant", "interessant"),
    ("intressant", "interessant"),
    ("komentar", "Kommentar"),
    ("maschiene", "Maschine"),
    ("nähmlich", "nämlich"),
    ("packet", "Paket"),
    ("probelm", "Problem"),
    ("reperieren", "reparieren"),
    ("schliessen", "schließen"),
    ("schliesslich", "schließlich"),
    ("seperat", "separat"),
    ("spass", "Spaß"),
    ("standart", "Standard"),
    ("strasse", "Straße"),
    ("strassen", "Straßen"),
    ("süss", "süß"),
    ("vieleicht", "vielleicht"),
    ("villeicht", "vielleicht"),
    ("warscheinlich", "wahrscheinlich"),
    ("weiss", "weiß"),
)

IT_EXCLUDE_WORDS: frozenset[str] = frozenset({
    # Rare homograph fossils that block folding to top-frequency accented words
    "cosi", "eta", "stara",
})

IT_ENSURE_WORDS: tuple[str, ...] = (
    "perché", "così", "più", "può", "già", "città", "università",
    "qualità", "sarà", "età", "starà", "caffè", "attività", "società",
    "possibilità", "realtà", "verità", "libertà", "difficoltà", "velocità",
    "quantità", "ciò", "farà", "avrà", "darà", "d'accordo", "un'altra",
    "un'idea", "l'uomo", "c'è",
)

IT_CONTRACTIONS: tuple[tuple[str, str], ...] = (
    ("daccordo", "d'accordo"),
    ("unpo", "un po'"),
)

IT_PHRASES: tuple[tuple[str, str], ...] = (
    ("un po", "un po'"),
)

IT_TYPOS: tuple[tuple[str, str], ...] = (
    ("accellerare", "accelerare"),
    ("acelerare", "accelerare"),
    ("coscenza", "coscienza"),
    ("efficente", "efficiente"),
    ("ingegnieria", "ingegneria"),
    ("propio", "proprio"),
    ("pultroppo", "purtroppo"),
    ("scenza", "scienza"),
    ("sufficente", "sufficiente"),
)

IT_HOMOGRAPHS: tuple[tuple[str, str, str], ...] = (
    ("po", "po'", "un"),
)

NL_ENSURE_WORDS: tuple[str, ...] = (
    "België", "Nederland", "Nederlands", "Nederlandse", "één", "ideeën",
    "cliënt", "patiënt", "café", "geïnteresseerd", "coördinatie",
    "financiële", "officiële", "industriële", "naïef", "reëel",
)

NL_TYPOS: tuple[tuple[str, str], ...] = (
    ("abbonement", "abonnement"),
    ("accomodatie", "accommodatie"),
    ("buro", "bureau"),
    ("kado", "cadeau"),
    ("konklusie", "conclusie"),
    ("mischien", "misschien"),
    ("onmiddelijk", "onmiddellijk"),
    ("proffesioneel", "professioneel"),
    ("zowiezo", "sowieso"),
)

PL_ENSURE_WORDS: tuple[str, ...] = (
    "się", "był", "była", "było", "może", "już", "również", "żeby",
    "właśnie", "dziękuję", "proszę", "cześć", "miłość", "żółty", "źródło",
    "państwo", "ćwiczenie", "Polska", "Polsce",
)

PL_EXCLUDE_WORDS: frozenset[str] = frozenset({
    "bylem",
})

PL_TYPOS: tuple[tuple[str, str], ...] = (
    ("napewno", "na pewno"),
    ("niewiem", "nie wiem"),
    ("odrazu", "od razu"),
    ("poprostu", "po prostu"),
    ("pozatym", "poza tym"),
    ("wogole", "w ogóle"),
    ("wogóle", "w ogóle"),
)

TR_ENSURE_WORDS: tuple[str, ...] = (
    "Türkçe", "Türkiye", "İstanbul", "Ankara", "İzmir", "İngilizce",
    "için", "değil", "çok", "şey", "çalışma", "öğrenci", "güneş", "şekil",
    "ışık", "kapı", "hazır", "büyük", "küçük", "nasıl", "artık", "şimdi",
    "aynı", "şekilde", "akşam", "kötü", "yarın", "yakın", "güzel", "çocuk",
)

TR_EXCLUDE_WORDS: frozenset[str] = frozenset({
    # Rare inflection/loanword fossils blocking top-frequency Turkish folds
    "sekil", "sekilde", "simdi", "ayni", "aksam", "kotu", "yarin", "yakin",
    "basarili", "bolum", "olum", "takim", "dun", "kaldi", "sayin", "yasamak",
})

TR_PROTECT_PLAIN: frozenset[str] = frozenset({
    "sure", "ask", "unlu", "kar", "kil", "on", "ol", "ad", "al",
})

TR_TYPOS: tuple[tuple[str, str], ...] = (
    ("birsey", "bir şey"),
    ("herkez", "herkes"),
    ("hersey", "her şey"),
    ("hiçbirsey", "hiçbir şey"),
    ("malesef", "maalesef"),
    ("orjinal", "orijinal"),
    ("şarz", "şarj"),
    ("yalnış", "yanlış"),
    ("yanlız", "yalnız"),
)

VI_ENSURE_WORDS: tuple[str, ...] = (
    "tiếng", "Việt", "việt", "Nam", "cảm", "ơn", "xin", "chào", "không",
    "có", "lỗi", "tạm", "biệt", "chúc", "mừng", "rất", "vui", "bao",
    "nhiêu", "thế", "nào", "tại", "sao", "như", "được", "rồi", "biết",
    "phải", "thể", "vấn", "đề", "thông", "tin", "ứng", "dụng", "ngôn",
    "ngữ", "dữ", "liệu", "hệ", "thống", "tài", "chương", "trình", "lập",
    "giao", "diện", "cài", "đặt", "chỉnh", "sửa", "tìm", "kiếm", "kết",
    "quả", "mặc", "định", "tự", "động", "chính", "tả", "thời", "gian",
    "hôm", "nay", "ngày", "mai", "qua", "người", "đã", "đang", "sẽ",
)

VI_PHRASES: tuple[tuple[str, str], ...] = (
    ("bao nhieu", "bao nhiêu"),
    ("cai dat", "cài đặt"),
    ("cam on", "cảm ơn"),
    ("chinh sua", "chỉnh sửa"),
    ("chinh ta", "chính tả"),
    ("chuc mung", "chúc mừng"),
    ("chuong trinh", "chương trình"),
    ("co the", "có thể"),
    ("du lieu", "dữ liệu"),
    ("duoc roi", "được rồi"),
    ("giao dien", "giao diện"),
    ("he thong", "hệ thống"),
    ("hom nay", "hôm nay"),
    ("hom qua", "hôm qua"),
    ("ket qua", "kết quả"),
    ("khong biet", "không biết"),
    ("khong co", "không có"),
    ("khong phai", "không phải"),
    ("lap trinh", "lập trình"),
    ("mac dinh", "mặc định"),
    ("ngay mai", "ngày mai"),
    ("ngon ngu", "ngôn ngữ"),
    ("nhu the", "như thế"),
    ("rat vui", "rất vui"),
    ("tai lieu", "tài liệu"),
    ("tai sao", "tại sao"),
    ("tam biet", "tạm biệt"),
    ("the nao", "thế nào"),
    ("thoi gian", "thời gian"),
    ("thong tin", "thông tin"),
    ("tieng viet", "tiếng Việt"),
    ("tim kiem", "tìm kiếm"),
    ("tu dong", "tự động"),
    ("ung dung", "ứng dụng"),
    ("van de", "vấn đề"),
    ("viet nam", "Việt Nam"),
    ("xin chao", "xin chào"),
    ("xin loi", "xin lỗi"),
)

ID_ENSURE_WORDS: tuple[str, ...] = (
    "Indonesia", "Jakarta", "silakan", "aktivitas", "analisis", "apotek",
    "atlet", "izin", "jadwal", "karier", "kualitas", "kuitansi", "nasihat",
    "objek", "praktik", "risiko", "sistem", "teknik", "terima", "kasih",
)

ID_TYPOS: tuple[tuple[str, str], ...] = (
    ("apapun", "apa pun"),
    ("dimana", "di mana"),
    ("disana", "di sana"),
    ("disini", "di sini"),
    ("jadual", "jadwal"),
    ("kwitansi", "kuitansi"),
    ("silahkan", "silakan"),
    ("tekhnik", "teknik"),
    ("terimakasih", "terima kasih"),
)

RU_ENSURE_WORDS: tuple[str, ...] = (
    "ещё", "всё", "её", "неё", "моё", "твоё", "своё", "нём", "чём",
    "идёт", "живёт", "придёт", "чёрный", "жёлтый", "йогурт", "май",
    "мой", "твой", "свой", "новый", "который", "привет", "спасибо",
)

UK_ENSURE_WORDS: tuple[str, ...] = (
    "Україна", "України", "Україні", "Україну", "Київ", "Києва",
    "її", "їх", "ґрунт", "м'яч", "п'ять", "зв'язку", "ім'я",
    "сьогодні", "мій", "твій", "новий", "який", "дякую", "привіт",
)

HI_ENSURE_WORDS: tuple[str, ...] = (
    "है", "हैं", "में", "नहीं", "और", "किया", "लिए", "भारत",
    "हिंदी", "हिन्दी", "नमस्ते", "धन्यवाद", "किताब", "पानी",
    "समय", "स्कूल", "क्योंकि", "बहुत", "अच्छा", "भाषा",
)


def _npm_url(pkg: str, version: str) -> str:
    if pkg.startswith("@"):
        _, name = pkg.split("/", 1)
        return f"https://registry.npmjs.org/{pkg}/-/{name}-{version}.tgz"
    return f"https://registry.npmjs.org/{pkg}/-/{pkg}-{version}.tgz"


def _npm_filename(pkg: str, version: str) -> str:
    if pkg.startswith("@"):
        scope, name = pkg[1:].split("/", 1)
        return f"{scope}-{name}-{version}.tgz"
    return f"{pkg}-{version}.tgz"


SPECS: tuple[LocaleSpec, ...] = (
    LocaleSpec(
        locale="en",
        wf_lang="en",
        mode="plain",
        target_words=30_000,
        source_kind="npm-hunspell",
        source_name="dictionary-en",
        source_version="4.0.0",
        source_url=_npm_url("dictionary-en", "4.0.0"),
        upstream_label="wooorm/dictionaries (`dictionary-en@4.0.0`, SCOWL en_US 2020.12.07)",
        license_spdx="MIT AND BSD",
        license_note="Permissive dual terms",
        allow_apostrophe=True,
        script="ascii",
        ensure_words=EN_ENSURE_WORDS,
        exclude_words=EN_EXCLUDE_WORDS,
        contractions=EN_CONTRACTIONS,
        typos=EN_TYPOS,
    ),
    LocaleSpec(
        locale="pt-BR",
        wf_lang="pt",
        mode="latin-fold",
        target_words=30_000,
        source_kind="npm-hunspell",
        source_name="dictionary-pt",
        source_version="4.0.0",
        source_url=_npm_url("dictionary-pt", "4.0.0"),
        upstream_label="wooorm/dictionaries (`dictionary-pt@4.0.0`, Projeto VERO pt_BR)",
        license_spdx="LGPL-3.0 OR MPL-2.0",
        license_note="Brazilian Portuguese spelling filter",
        zipf_diff_drop=1.50,
        ensure_words=PT_BR_ENSURE_WORDS,
        exclude_words=PT_BR_EXCLUDE_WORDS,
        protect_plain=PT_BR_PROTECT_PLAIN,
        typos=PT_BR_TYPOS,
        homographs=PT_BR_HOMOGRAPHS,
    ),
    LocaleSpec(
        locale="es",
        wf_lang="es",
        mode="latin-fold",
        target_words=25_000,
        source_kind="npm-hunspell",
        source_name="dictionary-es",
        source_version="4.0.0",
        source_url=_npm_url("dictionary-es", "4.0.0"),
        upstream_label="wooorm/dictionaries (`dictionary-es@4.0.0`, RLA-ES)",
        license_spdx="GPL-3.0 OR LGPL-3.0 OR MPL-1.1",
        license_note="Used under LGPL-3.0 / GPL-3.0",
        zipf_diff_drop=1.80,
        exclude_words=ES_EXCLUDE_WORDS,
        protect_plain=ES_PROTECT_PLAIN,
        typos=ES_TYPOS,
        homographs=ES_HOMOGRAPHS,
    ),
    LocaleSpec(
        locale="fr",
        wf_lang="fr",
        mode="latin-fold",
        target_words=25_000,
        source_kind="npm-hunspell",
        source_name="dictionary-fr",
        source_version="3.0.0",
        source_url=_npm_url("dictionary-fr", "3.0.0"),
        upstream_label="wooorm/dictionaries (`dictionary-fr@3.0.0`, Dicollecte)",
        license_spdx="MPL-2.0",
        license_note="Includes apostrophe elisions and `œ` ligatures",
        allow_apostrophe=True,
        zipf_diff_drop=1.80,
        ensure_words=FR_ENSURE_WORDS,
        exclude_words=FR_EXCLUDE_WORDS,
        protect_plain=FR_PROTECT_PLAIN,
        contractions=FR_CONTRACTIONS,
        typos=FR_TYPOS,
    ),
    LocaleSpec(
        locale="de",
        wf_lang="de",
        mode="latin-fold",
        target_words=25_000,
        source_kind="npm-hunspell",
        source_name="dictionary-de",
        source_version="3.0.0",
        source_url=_npm_url("dictionary-de", "3.0.0"),
        upstream_label="wooorm/dictionaries (`dictionary-de@3.0.0`, igerman98 de_DE)",
        license_spdx="GPL-3.0",
        license_note="Upstream dual `GPL-2.0 OR GPL-3.0`; selected under `GPL-3.0`",
        title_case_nouns=True,
        german_eszett=True,
        ensure_words=DE_ENSURE_WORDS,
        typos=DE_TYPOS,
    ),
    LocaleSpec(
        locale="it",
        wf_lang="it",
        mode="latin-fold",
        target_words=25_000,
        source_kind="npm-hunspell",
        source_name="dictionary-it",
        source_version="2.0.0",
        source_url=_npm_url("dictionary-it", "2.0.0"),
        upstream_label="wooorm/dictionaries (`dictionary-it@2.0.0`, Dizionario Italiano 5.0)",
        license_spdx="GPL-3.0",
        license_note="GPL-3.0",
        allow_apostrophe=True,
        zipf_diff_drop=1.80,
        ensure_words=IT_ENSURE_WORDS,
        exclude_words=IT_EXCLUDE_WORDS,
        contractions=IT_CONTRACTIONS,
        phrases=IT_PHRASES,
        typos=IT_TYPOS,
        homographs=IT_HOMOGRAPHS,
    ),
    LocaleSpec(
        locale="nl",
        wf_lang="nl",
        mode="latin-fold",
        target_words=25_000,
        source_kind="npm-hunspell",
        source_name="dictionary-nl",
        source_version="2.0.0",
        source_url=_npm_url("dictionary-nl", "2.0.0"),
        upstream_label="wooorm/dictionaries (`dictionary-nl@2.0.0`, OpenTaal)",
        license_spdx="BSD-3-Clause OR CC-BY-3.0",
        license_note="Used under BSD-3-Clause",
        zipf_diff_drop=1.80,
        ensure_words=NL_ENSURE_WORDS,
        typos=NL_TYPOS,
    ),
    LocaleSpec(
        locale="pl",
        wf_lang="pl",
        mode="latin-fold",
        target_words=25_000,
        source_kind="npm-hunspell",
        source_name="dictionary-pl",
        source_version="2.0.0",
        source_url=_npm_url("dictionary-pl", "2.0.0"),
        upstream_label="wooorm/dictionaries (`dictionary-pl@2.0.0`, Polish Native Lang Project)",
        license_spdx="GPL-3.0 OR LGPL-3.0 OR MPL-2.0",
        license_note="Used under MPL-2.0 / LGPL-3.0",
        zipf_diff_drop=1.80,
        ensure_words=PL_ENSURE_WORDS,
        exclude_words=PL_EXCLUDE_WORDS,
        typos=PL_TYPOS,
    ),
    LocaleSpec(
        locale="tr",
        wf_lang="tr",
        mode="latin-fold",
        target_words=25_000,
        source_kind="npm-hunspell",
        source_name="dictionary-tr",
        source_version="2.0.0",
        source_url=_npm_url("dictionary-tr", "2.0.0"),
        upstream_label="wooorm/dictionaries (`dictionary-tr@2.0.0`, hunspell-tr)",
        license_spdx="MIT",
        license_note="Preserves dotless `ı` and dotted `İ`",
        turkish_case=True,
        zipf_diff_drop=1.50,
        ensure_words=TR_ENSURE_WORDS,
        exclude_words=TR_EXCLUDE_WORDS,
        protect_plain=TR_PROTECT_PLAIN,
        typos=TR_TYPOS,
    ),
    LocaleSpec(
        locale="vi",
        wf_lang="vi",
        mode="vi-conservative",
        target_words=25_000,
        source_kind="npm-cspell-trie",
        source_name="@cspell/dict-vi-vn",
        source_version="3.0.7",
        source_url=_npm_url("@cspell/dict-vi-vn", "3.0.7"),
        upstream_label="streetsidesoftware/cspell-dicts (`@cspell/dict-vi-vn@3.0.7`)",
        license_spdx="MIT",
        license_note="Used instead of GPL-2.0 `dictionary-vi` for AGPL-3.0 compatibility",
        cspell_trie_member="package/vi.trie.gz",
        ensure_words=VI_ENSURE_WORDS,
        phrases=VI_PHRASES,
    ),
    LocaleSpec(
        locale="id",
        wf_lang="id",
        mode="plain",
        target_words=25_000,
        source_kind="libreoffice-hunspell",
        source_name="LibreOffice/dictionaries/id",
        source_version="2022.09.21",
        source_url=f"{LIBREOFFICE_RAW}/id",
        upstream_label=(
            "LibreOffice/dictionaries `id` (`2022.09.21`, upstream `hunspell-id`, "
            f"commit `{LIBREOFFICE_COMMIT[:12]}`)"
        ),
        license_spdx="LGPL-3.0-only",
        license_note="AGPL-3.0 compatible",
        script="ascii",
        lo_dir="id",
        lo_stem="id_ID",
        ensure_words=ID_ENSURE_WORDS,
        typos=ID_TYPOS,
    ),
    LocaleSpec(
        locale="ru",
        wf_lang="ru",
        mode="cyrillic-yo",
        target_words=25_000,
        source_kind="npm-hunspell",
        source_name="dictionary-ru",
        source_version="3.0.0",
        source_url=_npm_url("dictionary-ru", "3.0.0"),
        upstream_label="wooorm/dictionaries (`dictionary-ru@3.0.0`, A. Lebedev)",
        license_spdx="BSD-3-Clause",
        license_note="Preserves both `ё` and `й`",
        script="ru",
        ensure_words=RU_ENSURE_WORDS,
    ),
    LocaleSpec(
        locale="uk",
        wf_lang="uk",
        mode="cyrillic",
        target_words=25_000,
        source_kind="npm-hunspell",
        source_name="dictionary-uk",
        source_version="4.0.0",
        source_url=_npm_url("dictionary-uk", "4.0.0"),
        upstream_label="wooorm/dictionaries (`dictionary-uk@4.0.0`, spell-uk)",
        license_spdx="GPL-3.0",
        license_note="Preserves `ї`, `є`, `ґ`, `й`, and internal apostrophe",
        allow_apostrophe=True,
        script="uk",
        ensure_words=UK_ENSURE_WORDS,
    ),
    LocaleSpec(
        locale="hi",
        wf_lang="hi",
        mode="indic",
        target_words=25_000,
        source_kind="libreoffice-hunspell",
        source_name="LibreOffice/dictionaries/hi_IN",
        source_version="2008.02.01",
        source_url=f"{LIBREOFFICE_RAW}/hi_IN",
        upstream_label=(
            "LibreOffice/dictionaries `hi_IN` (`2008.02.01`, GNU Aspell Hindi, "
            f"commit `{LIBREOFFICE_COMMIT[:12]}`)"
        ),
        license_spdx="GPL-3.0",
        license_note="Upstream `GPL-2.0-or-later`; selected under `GPL-3.0`",
        script="hi",
        lo_dir="hi_IN",
        lo_stem="hi_IN",
        ensure_words=HI_ENSURE_WORDS,
    ),
)

# ---------------------------------------------------------------------------
# Pure-Python CSpell TrieXv3 reader (for MIT `@cspell/dict-vi-vn`)
# ---------------------------------------------------------------------------

_ESCAPE_MAP = {"\\n": "\n", "\\r": "\r", "\\\\": "\\"}
_BACK_CHARS = set("<23456789")


def decode_cspell_trie_v3(text: str) -> set[str]:
    """Decode a CSpell `TrieXv3` text stream into its complete word set."""
    lines = text.splitlines()
    try:
        data_idx = next(i for i, line in enumerate(lines) if "__DATA__" in line)
    except StopIteration as exc:
        raise ValueError("Missing __DATA__ marker in TrieXv3 stream") from exc

    header_rows = [
        line.strip()
        for line in lines[:data_idx]
        if line.strip() and not line.lstrip().startswith("#")
    ]
    if len(header_rows) < 2 or header_rows[0] != "TrieXv3":
        raise ValueError(f"Unsupported CSpell trie header: {header_rows[:2]!r}")
    match = re.fullmatch(r"base=(\d+)", header_rows[1])
    if not match:
        raise ValueError(f"Invalid TrieXv3 radix header: {header_rows[1]!r}")
    radix = int(match.group(1), 10)

    # Node representation: [children_dict_or_None, is_eow_bool]
    root: list = [{}, False]
    eow_singleton: list = [None, True]
    nodes: list[list] = [root, eow_singleton]
    stack: list[list] = [[root, ""]]
    curr = root
    depth = 0

    def insert_char(ch: str) -> None:
        nonlocal curr, depth
        if curr is eow_singleton:
            parent, edge = stack[depth]
            copy = [{}, True]
            parent[0][edge] = copy
            curr = copy
            nodes.append(curr)
        children = curr[0]
        if children is None:
            children = {}
            curr[0] = children
        parent = curr
        nxt = children.get(ch)
        if nxt is None:
            nxt = [None, False]
            children[ch] = nxt
        nodes.append(nxt)
        depth += 1
        if depth < len(stack):
            stack[depth][0] = parent
            stack[depth][1] = ch
        else:
            stack.append([parent, ch])
        curr = nxt

    def mark_eow() -> None:
        nonlocal curr
        if curr[0] is None:
            parent, edge = stack[depth]
            parent[0][edge] = eow_singleton
            if nodes[-1] is curr:
                nodes.pop()
            curr = eow_singleton
        else:
            curr[1] = True

    def reference(node_id: int) -> None:
        parent, edge = stack[depth]
        parent[0][edge] = nodes[node_id]
        nodes.pop()

    def back_step(num: int) -> None:
        nonlocal curr, depth
        if num <= 0:
            return
        depth -= num
        curr = stack[depth + 1][0]

    mode = "main"
    ref_buf: list[str] = []
    esc_prev = ""

    for line in lines[data_idx + 1 :]:
        for ch in line:
            if mode == "ref":
                if ch == ";":
                    reference(int("".join(ref_buf), radix) + 1)
                    ref_buf.clear()
                    mode = "main"
                else:
                    ref_buf.append(ch)
                continue
            if mode == "esc":
                if esc_prev:
                    resolved = _ESCAPE_MAP.get(esc_prev + ch, ch)
                    esc_prev = ""
                    mode = "main"
                    insert_char(resolved)
                elif ch == "\\":
                    esc_prev = ch
                else:
                    mode = "main"
                    insert_char(ch)
                continue
            if mode == "back":
                if ch in _BACK_CHARS:
                    back_step(1 if ch == "<" else int(ch) - 1)
                    continue
                mode = "main"
            # Main parser state
            if ch == "$":
                mark_eow()
                back_step(1)
                mode = "back"
            elif ch == "<":
                back_step(1)
                mode = "back"
            elif ch == "#":
                ref_buf.clear()
                mode = "ref"
            elif ch == "\\":
                esc_prev = ""
                mode = "esc"
            elif ch in ("\n", "\r"):
                continue
            else:
                insert_char(ch)

    words: set[str] = set()
    walk_stack: list[tuple[list, str]] = [(root, "")]
    while walk_stack:
        node, prefix = walk_stack.pop()
        if node[1] and prefix:
            words.add(prefix)
        children = node[0]
        if children:
            for edge, child in children.items():
                walk_stack.append((child, prefix + edge))
    return words


# ---------------------------------------------------------------------------
# Vietnamese oa / oe / uy old- vs new-style tone placement equivalence
# ---------------------------------------------------------------------------

_VI_NEW_TO_OLD = (
    ("òa", "oà"), ("óa", "oá"), ("ỏa", "oả"), ("õa", "oã"), ("ọa", "oạ"),
    ("òe", "oè"), ("óe", "oé"), ("ỏe", "oẻ"), ("õe", "oẽ"), ("ọe", "oẹ"),
    ("ùy", "uỳ"), ("úy", "uý"), ("ủy", "uỷ"), ("ũy", "uỹ"), ("ụy", "uỵ"),
)


def _vi_old_tone_variant(word: str) -> str | None:
    """Convert modern open-syllable `hóa`/`khỏe`/`thủy` to `hoá`/`khoẻ`/`thuỷ`."""
    for new_pair, old_pair in _VI_NEW_TO_OLD:
        if word.endswith(new_pair):
            if new_pair.endswith("y") and word.endswith("q" + new_pair):
                return None
            return word[:-2] + old_pair
    return None


# ---------------------------------------------------------------------------
# Character & script helpers
# ---------------------------------------------------------------------------

_RU_RE = re.compile(r"^[а-яёА-ЯЁ]+$")
_UK_RE = re.compile(r"^[а-яєіїґА-ЯЄІЇҐ]+(?:'[а-яєіїґА-ЯЄІЇҐ]+)*$")
_ASCII_PLAIN_RE = re.compile(r"^[a-zA-Z]+$")
_ASCII_APOS_RE = re.compile(r"^[a-zA-Z]+(?:'[a-zA-Z]+)?$")
_DEVA_MIN, _DEVA_MAX = "\u0900", "\u097f"
_APOS_NORMALIZE = str.maketrans({"’": "'", "ʼ": "'"})


def _is_latin_letter(ch: str) -> bool:
    if not ch.isalpha():
        return False
    code = ord(ch)
    if (0x41 <= code <= 0x5A) or (0x61 <= code <= 0x7A):
        return True
    if 0x00C0 <= code <= 0x024F or 0x1E00 <= code <= 0x1EFF:
        return True
    return "LATIN" in unicodedata.name(ch, "")


def is_valid_token(word: str, spec: LocaleSpec) -> bool:
    if len(word) < 2:
        return False
    if "-" in word or any(ch.isspace() or ch.isdigit() for ch in word):
        return False
    if spec.turkish_case and "\u0307" in word:
        return False

    if spec.script == "ascii":
        pattern = _ASCII_APOS_RE if spec.allow_apostrophe else _ASCII_PLAIN_RE
        return bool(pattern.fullmatch(word))

    if spec.script == "ru":
        return bool(_RU_RE.fullmatch(word))

    if spec.script == "uk":
        return bool(_UK_RE.fullmatch(word))

    if spec.script == "hi":
        # Keep all Devanagari combining marks (vowel matras, nukta, virama,
        # anusvara, chandrabindu) intact — never strip \p{Mn}!
        if unicodedata.category(word[0]) != "Lo":
            return False
        for ch in word:
            if not (_DEVA_MIN <= ch <= _DEVA_MAX):
                return False
            if unicodedata.category(ch) not in ("Lo", "Mn", "Mc"):
                return False
        return True

    # General Latin script
    if "'" in word:
        if not spec.allow_apostrophe:
            return False
        if word.startswith("'") or word.endswith("'") or "''" in word:
            return False
        return all(ch == "'" or _is_latin_letter(ch) for ch in word)
    return all(_is_latin_letter(ch) for ch in word)


def fold_latin(word: str) -> str:
    """Fold Latin diacritics & special strokes for collision detection."""
    s = (
        word.replace("ł", "l")
        .replace("Ł", "L")
        .replace("ı", "i")
        .replace("İ", "i")
        .replace("đ", "d")
        .replace("Đ", "D")
    )
    return "".join(
        ch for ch in unicodedata.normalize("NFD", s) if unicodedata.category(ch) != "Mn"
    ).lower()


def title_case(word: str, turkish: bool = False) -> str:
    if not word:
        return word
    head = word[0]
    if turkish:
        if head == "i":
            return "İ" + word[1:]
        if head == "ı":
            return "I" + word[1:]
    return head.upper() + word[1:]


def _german_eszett_variants(word: str) -> list[str]:
    """Generate non-empty non-overlapping `ss` -> `ß` substitutions (<=3 sites)."""
    positions: list[int] = []
    idx = 0
    while True:
        pos = word.find("ss", idx)
        if pos == -1:
            break
        positions.append(pos)
        idx = pos + 2
    if not positions or len(positions) > 3:
        return []
    out: list[str] = []
    n = len(positions)
    for mask in range(1, 1 << n):
        parts: list[str] = []
        cursor = 0
        for bit in range(n):
            if mask & (1 << bit):
                p = positions[bit]
                parts.append(word[cursor:p])
                parts.append("ß")
                cursor = p + 2
        parts.append(word[cursor:])
        out.append("".join(parts))
    return out


# ---------------------------------------------------------------------------
# Download & Hunspell invocation
# ---------------------------------------------------------------------------

def _download(url: str, dest: Path) -> None:
    if dest.exists() and dest.stat().st_size > 0:
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    req = urllib.request.Request(url, headers={"User-Agent": "etude-dict-builder/1.0"})
    with urllib.request.urlopen(req, timeout=60) as resp, tmp.open("wb") as fh:
        shutil.copyfileobj(resp, fh)
    tmp.replace(dest)


def _assert_npm_license_safe(pkg_json: dict, spec: LocaleSpec) -> None:
    raw = str(pkg_json.get("license", "")).strip()
    if raw in FORBIDDEN_SPDX:
        raise RuntimeError(
            f"Refusing {spec.source_name}@{spec.source_version}: forbidden license {raw!r}"
        )


def prepare_source(spec: LocaleSpec, cache_dir: Path) -> Path:
    """Download/extract the upstream dictionary and return its path/base."""
    npm_dir = cache_dir / "npm"
    hs_dir = cache_dir / "hunspell" / spec.locale

    if spec.source_kind == "npm-hunspell":
        tgz = npm_dir / _npm_filename(spec.source_name, spec.source_version)
        _download(spec.source_url, tgz)
        dic_path = hs_dir / "index.dic"
        aff_path = hs_dir / "index.aff"
        with tarfile.open(tgz, "r:gz") as tf:
            pj_file = tf.extractfile("package/package.json")
            if pj_file is None:
                raise RuntimeError(f"Missing package.json in {tgz.name}")
            _assert_npm_license_safe(json.load(pj_file), spec)
            if not (dic_path.exists() and aff_path.exists()):
                hs_dir.mkdir(parents=True, exist_ok=True)
                for name in ("index.dic", "index.aff"):
                    member = tf.extractfile(f"package/{name}")
                    if member is None:
                        raise RuntimeError(f"Missing package/{name} in {tgz.name}")
                    (hs_dir / name).write_bytes(member.read())
        return hs_dir / "index"

    if spec.source_kind == "npm-cspell-trie":
        tgz = npm_dir / _npm_filename(spec.source_name, spec.source_version)
        _download(spec.source_url, tgz)
        with tarfile.open(tgz, "r:gz") as tf:
            pj_file = tf.extractfile("package/package.json")
            if pj_file is None:
                raise RuntimeError(f"Missing package.json in {tgz.name}")
            _assert_npm_license_safe(json.load(pj_file), spec)
        return tgz

    if spec.source_kind == "libreoffice-hunspell":
        hs_dir.mkdir(parents=True, exist_ok=True)
        dic_path = hs_dir / "index.dic"
        aff_path = hs_dir / "index.aff"
        _download(f"{spec.source_url}/{spec.lo_stem}.dic", dic_path)
        _download(f"{spec.source_url}/{spec.lo_stem}.aff", aff_path)
        return hs_dir / "index"

    raise ValueError(f"Unknown source_kind: {spec.source_kind}")


def hunspell_accept(dict_base: Path, words: Iterable[str]) -> set[str]:
    """Return the subset of `words` accepted as valid by Hunspell.

    Explicitly isolates `-p /dev/null` and clean `HOME` so no host-local
    personal Hunspell dictionary can leak private entries into the build.
    """
    word_list = list(words)
    if not word_list:
        return set()
    word_set = set(word_list)
    env = {"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "LC_ALL": "C.UTF-8"}
    payload = ("\n".join(word_list) + "\n").encode("utf-8")
    proc = subprocess.run(
        ["hunspell", "-d", str(dict_base), "-p", os.devnull, "-G", "-i", "UTF-8"],
        input=payload,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        env=env,
        check=True,
    )
    # Only return tokens matching the exact input set so tokenization splits
    # inside Hunspell can never inject partial fragments.
    accepted = set(proc.stdout.decode("utf-8", errors="replace").splitlines())
    return accepted & word_set


# ---------------------------------------------------------------------------
# Pack builder
# ---------------------------------------------------------------------------

def _zipf_x10(wordfreq_mod, word: str, wf_lang: str, floor: int = 10) -> tuple[float, int]:
    raw = float(wordfreq_mod.zipf_frequency(word, wf_lang, "best"))
    if raw <= 0.0:
        raw = float(wordfreq_mod.zipf_frequency(word.lower(), wf_lang, "best"))
    zx10 = max(floor, int(round(raw * 10.0))) if raw > 0.0 else floor
    return (max(raw, zx10 / 10.0 - 0.049), zx10)


def build_vietnamese_words(spec: LocaleSpec, tgz_path: Path, wordfreq_mod) -> list[tuple[str, int]]:
    with tarfile.open(tgz_path, "r:gz") as tf:
        member = tf.extractfile(spec.cspell_trie_member)
        if member is None:
            raise RuntimeError(f"Missing {spec.cspell_trie_member} in {tgz_path.name}")
        raw_text = gzip.decompress(member.read()).decode("utf-8")

    trie_words = decode_cspell_trie_v3(raw_text)
    valid_lower = {
        unicodedata.normalize("NFC", w).lower()
        for w in trie_words
        if not w.isupper() and is_valid_token(unicodedata.normalize("NFC", w), spec)
    }

    scored: dict[str, tuple[float, int]] = {}
    wf_tokens = wordfreq_mod.top_n_list(spec.wf_lang, spec.candidate_limit, wordlist="best")
    for tok in wf_tokens:
        w = unicodedata.normalize("NFC", tok)
        if not is_valid_token(w, spec) or w in spec.exclude_words:
            continue
        ok = w in valid_lower
        if not ok:
            alt = _vi_old_tone_variant(w)
            ok = alt is not None and alt in valid_lower
        if ok and w not in scored:
            scored[w] = _zipf_x10(wordfreq_mod, w, spec.wf_lang)

    # Append remaining valid lowercase syllables from the MIT trie at baseline Zipf 2.0
    # so SymSpell recognizes valid rare Vietnamese syllables too.
    for w in sorted(valid_lower):
        if w not in scored and w not in spec.exclude_words:
            # Skip obvious foreign/stray non-Vietnamese tokens without diacritics if unused in wordfreq
            scored[w] = (2.0, 20)

    for w in spec.ensure_words:
        nw = unicodedata.normalize("NFC", w)
        if nw not in scored:
            scored[nw] = _zipf_x10(wordfreq_mod, nw, spec.wf_lang, floor=35)

    ranked = sorted(scored.items(), key=lambda kv: (-kv[1][1], -kv[1][0], kv[0]))[
        : spec.target_words
    ]
    return [(w, zx10) for w, (_, zx10) in ranked]


def build_hunspell_words(spec: LocaleSpec, dict_base: Path, wordfreq_mod) -> list[tuple[str, int]]:
    wf_tokens = wordfreq_mod.top_n_list(spec.wf_lang, spec.candidate_limit, wordlist="best")

    candidates: list[str] = []
    seen_cand: set[str] = set()
    for raw_tok in wf_tokens:
        tok = unicodedata.normalize("NFC", raw_tok)
        if spec.allow_apostrophe:
            tok = tok.translate(_APOS_NORMALIZE)
        if tok in seen_cand or not is_valid_token(tok, spec):
            continue
        if tok in spec.exclude_words or tok.lower() in spec.exclude_words:
            continue
        seen_cand.add(tok)
        candidates.append(tok)

    # Validate plain tokens separately from apostrophe tokens so dictionaries whose
    # WORDCHARS omit `'` never produce misleading tokenization splits.
    plain_cands = [w for w in candidates if "'" not in w]
    apos_cands = [w for w in candidates if "'" in w]

    valid_low = hunspell_accept(dict_base, plain_cands)
    valid_apos = hunspell_accept(dict_base, apos_cands) if apos_cands else set()

    # German noun Title Case recovery (only for tokens rejected in lowercase!)
    title_map: dict[str, str] = {}
    if spec.title_case_nouns:
        rejected = [w for w in plain_cands if w not in valid_low]
        titled = [title_case(w, turkish=spec.turkish_case) for w in rejected]
        valid_title = hunspell_accept(dict_base, titled)
        for low, cap in zip(rejected, titled):
            if cap in valid_title:
                title_map[low] = cap

    # German `ss` -> `ß` recovery (wordfreq casefolds `ß` to `ss`, whereas de_DE
    # Hunspell rejects `gross`/`strasse`/`grösse` and requires `groß`/`Straße`/`Größe`).
    eszett_map: dict[str, str] = {}
    if spec.german_eszett:
        still_rejected = [
            w for w in plain_cands if w not in valid_low and w not in title_map and "ss" in w
        ]
        variant_pairs: dict[str, list[str]] = {}
        all_low_variants: list[str] = []
        for w in still_rejected:
            vs = _german_eszett_variants(w)
            if vs:
                variant_pairs[w] = vs
                all_low_variants.extend(vs)
        valid_sz_low = hunspell_accept(dict_base, all_low_variants)
        rem_for_title: list[str] = []
        for w, vs in variant_pairs.items():
            low_hits = [v for v in vs if v in valid_sz_low]
            if low_hits:
                eszett_map[w] = low_hits[0]
            else:
                rem_for_title.extend(title_case(v) for v in vs)
        valid_sz_title = hunspell_accept(dict_base, rem_for_title)
        for w, vs in variant_pairs.items():
            if w in eszett_map:
                continue
            for v in vs:
                cap = title_case(v)
                if cap in valid_sz_title:
                    eszett_map[w] = cap
                    break

    scored: dict[str, tuple[float, int]] = {}
    for w in candidates:
        resolved: str | None = None
        if "'" in w:
            if w in valid_apos:
                resolved = w
        elif w in valid_low:
            resolved = w
        elif w in title_map:
            resolved = title_map[w]
        elif w in eszett_map:
            resolved = eszett_map[w]
        if resolved is None:
            continue
        if resolved in spec.exclude_words or resolved.lower() in spec.exclude_words:
            continue
        # Use the original wordfreq token `w` for frequency lookup (critical for
        # German `ß` words since wordfreq stores them casefolded as `ss`).
        score = _zipf_x10(wordfreq_mod, w, spec.wf_lang)
        prev = scored.get(resolved)
        if prev is None or score[0] > prev[0]:
            scored[resolved] = score

    # Drop extreme rare-inflection plain collisions where an accented twin is
    # overwhelmingly more frequent (e.g. pt-BR `amanha` 3sg verb `amanhar` vs `amanhã`,
    # tr `simdi` vs `şimdi`, es `anos` vs `años`).
    if spec.zipf_diff_drop is not None:
        best_accented: dict[str, float] = {}
        for w, (raw_z, _) in scored.items():
            folded = fold_latin(w)
            if w.lower() != folded:
                prev_z = best_accented.get(folded, 0.0)
                if raw_z > prev_z:
                    best_accented[folded] = raw_z
        to_drop = [
            w
            for w, (raw_z, _) in scored.items()
            if w.lower() == fold_latin(w)
            and w.lower() not in spec.protect_plain
            and (best_accented.get(w.lower(), 0.0) - raw_z) >= spec.zipf_diff_drop
        ]
        for w in to_drop:
            del scored[w]

    # Inject curated required words (with real wordfreq score when available).
    ensured_set: set[str] = set()
    for w in spec.ensure_words:
        nw = unicodedata.normalize("NFC", w)
        if not is_valid_token(nw, spec):
            raise ValueError(f"[{spec.locale}] ensure_word failed token check: {nw!r}")
        ensured_set.add(nw)
        if nw not in scored:
            lookup = nw.replace("ß", "ss") if spec.german_eszett else nw
            scored[nw] = _zipf_x10(wordfreq_mod, lookup, spec.wf_lang, floor=32)

    ranked_all = sorted(scored.items(), key=lambda kv: (-kv[1][1], -kv[1][0], kv[0]))
    top = ranked_all[: spec.target_words]
    top_keys = {w for w, _ in top}

    # Guarantee every ensured word survives the top-N slice by replacing lowest-ranked
    # non-ensured tail entries when needed.
    missing_ensured = [w for w in ensured_set if w not in top_keys]
    if missing_ensured:
        kept = list(top)
        for mw in sorted(missing_ensured):
            for idx in range(len(kept) - 1, -1, -1):
                if kept[idx][0] not in ensured_set:
                    kept.pop(idx)
                    break
            kept.append((mw, scored[mw]))
        kept.sort(key=lambda kv: (-kv[1][1], -kv[1][0], kv[0]))
        top = kept[: spec.target_words]

    return [(w, zx10) for w, (_, zx10) in top]


def render_dict_text(spec: LocaleSpec, words: list[tuple[str, int]]) -> str:
    word_low_set = {w.lower() for w, _ in words}

    def _clean_pairs(pairs: tuple[tuple[str, str], ...], label: str) -> list[tuple[str, str]]:
        seen: set[str] = set()
        out: list[tuple[str, str]] = []
        for key, repl in sorted(pairs, key=lambda kv: kv[0]):
            k = unicodedata.normalize("NFC", key.strip().lower())
            r = unicodedata.normalize("NFC", repl.strip())
            if not k or not r or k == r.lower():
                continue
            if "\t" in k or "\t" in r or "\n" in k or "\n" in r:
                raise ValueError(f"[{spec.locale}] Invalid tab/newline in {label}: {k!r} -> {r!r}")
            if k in seen:
                raise ValueError(f"[{spec.locale}] Duplicate key in {label}: {k!r}")
            if label in ("contractions", "typos") and k in word_low_set:
                raise ValueError(
                    f"[{spec.locale}] {label} key {k!r} shadows valid word in [words]"
                )
            seen.add(k)
            out.append((k, r))
        return out

    contractions = _clean_pairs(spec.contractions, "contractions")
    phrases = _clean_pairs(spec.phrases, "phrases")
    typos = _clean_pairs(spec.typos, "typos")

    homographs: list[tuple[str, str, str]] = []
    seen_h: set[str] = set()
    for key, repl, triggers in spec.homographs:
        k = unicodedata.normalize("NFC", key.strip().lower())
        r = unicodedata.normalize("NFC", repl.strip())
        t = unicodedata.normalize("NFC", triggers.strip())
        if k in seen_h:
            raise ValueError(f"[{spec.locale}] Duplicate homograph key: {k!r}")
        seen_h.add(k)
        homographs.append((k, r, t))

    lines: list[str] = [f"# etude-dict v1 {spec.locale}", "[words]"]
    lines.extend(f"{w}\t{zx10}" for w, zx10 in words)
    lines.append("[contractions]")
    lines.extend(f"{k}\t{r}" for k, r in contractions)
    lines.append("[phrases]")
    lines.extend(f"{k}\t{r}" for k, r in phrases)
    lines.append("[typos]")
    lines.extend(f"{k}\t{r}" for k, r in typos)
    lines.append("[homographs]")
    lines.extend(f"{k}\t{r}\t{t}" for k, r, t in homographs)
    return "\n".join(lines) + "\n"


def render_licenses_md(wf_version: str) -> str:
    rows = [
        f"| `{s.locale}` | `{s.mode}` | {s.upstream_label} | `{s.license_spdx}` | {s.license_note} |"
        for s in SPECS
    ]
    return "\n".join([
        "# Spellcheck Dictionary Licenses (`dicts/v1`)",
        "",
        "All offline `.dict` packs in this directory are generated reproducibly by",
        "`scripts/build-spell-dicts.py`. Every upstream dictionary source is licensed",
        "under AGPL-3.0-compatible terms (**zero `GPL-2.0-only` sources**).",
        "",
        "## Per-Locale Dictionary Sources",
        "",
        "| Locale | Mode | Upstream Source | License | Notes |",
        "| --- | --- | --- | --- | --- |",
        *rows,
        "",
        "CJK locales (`ja`, `ko`, `zh-CN`, `zh-TW`) are listed in `manifest.json` with",
        "`\"mode\": \"ime\"` and ship no `.dict` file (handled by the system IME).",
        "",
        "## Frequency Ranking Data",
        "",
        f"- **`wordfreq` `{wf_version}`** (Robyn Speer / Luminoso, "
        "https://github.com/rspeer/wordfreq): code licensed under `Apache-2.0`; "
        "word frequency data licensed under **`CC-BY-SA-4.0`**.",
        "- Underlying frequency corpora credited by `wordfreq` include Wikipedia, "
        "SUBTLEX, OpenSubtitles, Exquisite Corpus, Google Books Ngrams, Leeds "
        "Internet Corpus, OSCAR, GlobalVoices, Twitter, and Reddit.",
        "- Frequency rankings are intersected with the authoritative dictionary for "
        "each locale to remove unaccented web typos and out-of-locale noise.",
        "",
        "## Dual-License Selections",
        "",
        "- `de` (`dictionary-de@3.0.0`, igerman98): dual-licensed `GPL-2.0 OR GPL-3.0`; "
        "redistributed here under **`GPL-3.0`**.",
        "- `hi` (LibreOffice `dictionaries/hi_IN`, GNU Aspell Hindi): licensed "
        "`GPL-2.0-or-later`; redistributed here under **`GPL-3.0`**.",
        "- `vi` (`@cspell/dict-vi-vn@3.0.7`): selected (`MIT`) instead of "
        "`dictionary-vi` to avoid `GPL-2.0` licensing conflicts.",
        "",
    ])


# ---------------------------------------------------------------------------
# Verification suite
# ---------------------------------------------------------------------------

def parse_dict_bytes(raw_gz: bytes, expected_locale: str) -> dict[str, list[str]]:
    text = gzip.decompress(raw_gz).decode("utf-8")
    lines = text.splitlines()
    expected_header = f"# etude-dict v1 {expected_locale}"
    if not lines or lines[0] != expected_header:
        raise AssertionError(
            f"[{expected_locale}] Bad header: {lines[0] if lines else '<empty>'!r}"
        )
    sections: dict[str, list[str]] = {}
    current: str | None = None
    expected_sections = ("words", "contractions", "phrases", "typos", "homographs")
    for line in lines[1:]:
        if line.startswith("[") and line.endswith("]"):
            current = line[1:-1]
            if current in sections:
                raise AssertionError(f"[{expected_locale}] Duplicate section [{current}]")
            sections[current] = []
        else:
            if current is None:
                raise AssertionError(f"[{expected_locale}] Line outside section: {line!r}")
            sections[current].append(line)
    if tuple(sections.keys()) != expected_sections:
        raise AssertionError(
            f"[{expected_locale}] Section order mismatch: {tuple(sections.keys())}"
        )
    return sections


def verify_output(out_dir: Path) -> None:
    manifest_path = out_dir / "manifest.json"
    licenses_path = out_dir / "LICENSES.md"
    if not manifest_path.is_file():
        raise AssertionError(f"Missing {manifest_path}")
    if not licenses_path.is_file():
        raise AssertionError(f"Missing {licenses_path}")

    lic_text = licenses_path.read_text(encoding="utf-8")
    # Allow the explanatory phrase "zero `GPL-2.0-only` sources", reject any table cell.
    for line in lic_text.splitlines():
        if line.startswith("|") and "GPL-2.0-only" in line:
            raise AssertionError(f"Forbidden GPL-2.0-only entry in LICENSES.md: {line}")

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    assert manifest.get("version") == 1, f"Bad manifest version: {manifest.get('version')}"
    locales_obj = manifest["locales"]

    expected_all = {s.locale for s in SPECS} | set(IME_LOCALES)
    assert set(locales_obj.keys()) == expected_all, (
        f"Manifest locale mismatch: {sorted(locales_obj.keys())}"
    )

    for ime in IME_LOCALES:
        assert locales_obj[ime] == {"mode": "ime"}, f"Bad IME entry for {ime}: {locales_obj[ime]}"
        assert not (out_dir / f"{ime}.dict").exists(), f"Unexpected .dict for IME locale {ime}"

    parsed_words: dict[str, set[str]] = {}
    parsed_sections: dict[str, dict[str, list[str]]] = {}
    total_dict_bytes = 0

    for spec in SPECS:
        entry = locales_obj[spec.locale]
        assert entry["mode"] == spec.mode, f"[{spec.locale}] mode mismatch"
        assert entry["file"] == f"{spec.locale}.dict", f"[{spec.locale}] file mismatch"
        dict_path = out_dir / entry["file"]
        raw = dict_path.read_bytes()
        assert len(raw) == entry["bytes"], f"[{spec.locale}] bytes mismatch"
        sha = hashlib.sha256(raw).hexdigest()
        assert sha == entry["sha256"], f"[{spec.locale}] sha256 mismatch"
        total_dict_bytes += len(raw)

        sections = parse_dict_bytes(raw, spec.locale)
        words: set[str] = set()
        prev_zx10 = 10_000
        for row in sections["words"]:
            parts = row.split("\t")
            assert len(parts) == 2, f"[{spec.locale}] Bad word row: {row!r}"
            w, z_str = parts
            zx10 = int(z_str)
            assert zx10 <= prev_zx10, f"[{spec.locale}] Non-monotonic Zipf at {w!r}"
            prev_zx10 = zx10
            assert w == unicodedata.normalize("NFC", w), f"[{spec.locale}] Non-NFC: {w!r}"
            assert is_valid_token(w, spec), f"[{spec.locale}] Invalid token: {w!r}"
            assert w not in words, f"[{spec.locale}] Duplicate word: {w!r}"
            words.add(w)
        assert len(words) == entry["words"], f"[{spec.locale}] word count mismatch"

        words_low = {w.lower() for w in words}
        for sec_name in ("contractions", "typos"):
            for row in sections[sec_name]:
                k, r = row.split("\t")
                assert k not in words_low, (
                    f"[{spec.locale}] [{sec_name}] key {k!r} shadows [words]"
                )
                assert r, f"[{spec.locale}] Empty replacement for {k!r}"

        for row in sections["phrases"]:
            k, r = row.split("\t")
            assert len(k.split(" ")) == 2, f"[{spec.locale}] Phrase not 2 words: {k!r}"
            assert r

        for row in sections["homographs"]:
            parts = row.split("\t")
            assert len(parts) == 3 and all(parts), f"[{spec.locale}] Bad homograph: {row!r}"

        parsed_words[spec.locale] = words
        parsed_sections[spec.locale] = sections

    # Spot-checks: presence & absence across all 14 locales
    must_have: dict[str, tuple[str, ...]] = {
        "pt-BR": (
            "não", "você", "também", "acentuação", "cabeçalho", "página", "código",
            "renderização", "rasterização", "otimização", "configuração",
            "implementação", "sincronização", "tá", "tô", "né", "pra", "pro",
            "fato", "ótimo", "ação", "direto", "amanhã", "música", "vídeo",
        ),
        "en": (
            "the", "receive", "definitely", "separate", "don't", "doesn't",
            "can't", "won't", "I'm", "I've", "I'll", "I'd", "it's", "that's",
            "you're", "they're", "we're", "let's", "who's", "English",
        ),
        "es": (
            "español", "también", "después", "aquí", "así", "información",
            "acción", "corazón", "año", "niño", "había", "sería", "más", "está",
        ),
        "fr": (
            "français", "être", "après", "très", "déjà", "cœur", "sœur",
            "œuvre", "œuf", "aujourd'hui", "quelqu'un", "jusqu'à", "c'est",
            "j'ai", "d'accord", "quelle",
        ),
        "de": (
            "über", "für", "können", "müssen", "möchte", "schön", "groß",
            "Straße", "Änderung", "Möglichkeit", "Übung", "Bücher", "Größe",
            "natürlich", "ungefähr", "zurück", "weiß", "heißt", "schon",
        ),
        "it": (
            "perché", "così", "più", "può", "già", "città", "università",
            "qualità", "sarà", "caffè", "attività", "ce",
        ),
        "nl": (
            "één", "ideeën", "cliënt", "patiënt", "café", "geïnteresseerd",
            "België", "coördinatie", "financiële", "officiële", "naïef", "reëel",
        ),
        "pl": (
            "się", "był", "była", "może", "już", "również", "żeby", "właśnie",
            "dziękuję", "proszę", "cześć", "miłość", "żółty", "źródło",
            "państwo", "ćwiczenie",
        ),
        "tr": (
            "için", "değil", "çok", "şey", "Türkçe", "Türkiye", "İstanbul",
            "çalışma", "öğrenci", "güneş", "şekil", "ışık", "kapı", "hazır",
            "büyük", "küçük", "nasıl", "artık", "şimdi", "aynı",
        ),
        "vi": (
            "tiếng", "việt", "được", "không", "người", "cảm", "ơn", "chào",
            "lỗi", "thế", "nào", "tại", "sao", "hóa", "khỏe", "thủy",
        ),
        "id": (
            "yang", "dan", "ini", "dari", "untuk", "dengan", "tidak",
            "silakan", "aktivitas", "analisis", "risiko", "sistem", "terima",
        ),
        "ru": (
            "ещё", "всё", "моё", "идёт", "чёрный", "жёлтый", "йогурт",
            "май", "мой", "твой", "свой", "новый", "который", "спасибо",
        ),
        "uk": (
            "Україна", "її", "їх", "ґрунт", "м'яч", "п'ять", "зв'язку",
            "ім'я", "сьогодні", "мій", "новий", "дякую", "привіт",
        ),
        "hi": (
            "है", "हैं", "में", "नहीं", "और", "किया", "लिए", "भारत",
            "हिंदी", "नमस्ते", "धन्यवाद", "किताब", "पानी", "क्योंकि", "भाषा",
        ),
    }

    must_omit: dict[str, tuple[str, ...]] = {
        "pt-BR": (
            "nao", "voce", "tambem", "acentuacao", "cabecalho", "pagina", "codigo",
            "ta", "to", "ne", "eh", "ja", "so", "la", "ate", "facto", "factos",
            "óptimo", "acção", "directo", "exacto", "amanha", "faco", "apos", "tao",
        ),
        "en": (
            "dont", "doesnt", "didnt", "cant", "wont", "isnt", "arent",
            "wasnt", "werent", "havent", "hasnt", "hadnt", "wouldnt",
            "couldnt", "shouldnt", "thats", "whats", "theres", "heres",
            "youre", "theyre", "weve", "youve", "theyve", "ive", "im",
        ),
        "es": ("espanol", "tambien", "despues", "informacion", "accion", "corazon", "nino"),
        "fr": ("francais", "etre", "apres", "tres", "deja", "coeur", "soeur", "oeuvre"),
        "it": ("perche", "cosi", "piu", "puo", "gia", "citta", "eta"),
        "tr": ("icin", "degil", "cok", "sey", "sekil", "simdi", "ayni", "kotu"),
    }

    for loc, items in must_have.items():
        missing = [w for w in items if w not in parsed_words[loc]]
        assert not missing, f"[{loc}] Missing expected words: {missing}"

    for loc, items in must_omit.items():
        leaked = [w for w in items if w in parsed_words[loc]]
        assert not leaked, f"[{loc}] Forbidden unaccented/fossil words present: {leaked}"

    # Verify script-specific special characters are intact in corpus
    assert any("ł" in w for w in parsed_words["pl"]), "Missing Polish ł"
    assert any("ı" in w for w in parsed_words["tr"]), "Missing Turkish dotless ı"
    assert not any("\u0307" in w for w in parsed_words["tr"]), "Stray U+0307 in Turkish"
    assert any("đ" in w for w in parsed_words["vi"]), "Missing Vietnamese đ"
    assert any("ß" in w for w in parsed_words["de"]), "Missing German ß"
    assert any("œ" in w for w in parsed_words["fr"]), "Missing French œ"
    assert any("й" in w for w in parsed_words["ru"]), "Missing Russian й"
    assert any("ё" in w for w in parsed_words["ru"]), "Missing Russian ё"
    assert any("ї" in w for w in parsed_words["uk"]), "Missing Ukrainian ї"
    assert any("й" in w for w in parsed_words["uk"]), "Missing Ukrainian й"
    assert sum(
        1 for w in parsed_words["hi"] if any(unicodedata.category(c) == "Mn" for c in w)
    ) > 10_000, "Hindi combining marks (\\p{Mn}) appear stripped!"

    # Check Vietnamese curated phrase table populated
    vi_phrases = dict(row.split("\t") for row in parsed_sections["vi"]["phrases"])
    assert vi_phrases.get("tieng viet") == "tiếng Việt"
    assert vi_phrases.get("cam on") == "cảm ơn"
    assert vi_phrases.get("xin chao") == "xin chào"
    assert len(vi_phrases) >= 35

    # Check total size stays within compact budget
    total_dir_bytes = sum(p.stat().st_size for p in out_dir.iterdir() if p.is_file())
    assert 900_000 <= total_dir_bytes <= 2_400_000, (
        f"Unexpected total dicts/v1 size: {total_dir_bytes} bytes"
    )

    print(
        f"VERIFY OK: {len(SPECS)} packs + {len(IME_LOCALES)} IME locales, "
        f"dicts={total_dict_bytes / 1024:.1f} KiB, "
        f"total_dir={total_dir_bytes / (1024 * 1024):.2f} MiB"
    )


def build_all(out_dir: Path, cache_dir: Path) -> None:
    if shutil.which("hunspell") is None:
        raise RuntimeError("`hunspell` executable not found on PATH")

    try:
        import wordfreq  # type: ignore[import-not-found]
    except ImportError as exc:
        raise RuntimeError(
            "Python package `wordfreq` is required. Install it in a temporary venv first."
        ) from exc

    wf_version = importlib.metadata.version("wordfreq")
    out_dir.mkdir(parents=True, exist_ok=True)
    cache_dir.mkdir(parents=True, exist_ok=True)

    manifest_locales: dict[str, dict] = {}
    for spec in SPECS:
        src = prepare_source(spec, cache_dir)
        if spec.source_kind == "npm-cspell-trie":
            words = build_vietnamese_words(spec, src, wordfreq)
        else:
            words = build_hunspell_words(spec, src, wordfreq)

        text = render_dict_text(spec, words)
        gz_bytes = gzip.compress(text.encode("utf-8"), compresslevel=9, mtime=0)
        file_name = f"{spec.locale}.dict"
        (out_dir / file_name).write_bytes(gz_bytes)
        sha = hashlib.sha256(gz_bytes).hexdigest()

        manifest_locales[spec.locale] = {
            "mode": spec.mode,
            "file": file_name,
            "words": len(words),
            "bytes": len(gz_bytes),
            "sha256": sha,
        }
        print(
            f"  {spec.locale:6s} | {spec.mode:15s} | {len(words):6d} words | "
            f"{len(gz_bytes) / 1024:6.1f} KiB | {spec.license_spdx}"
        )

    for ime in IME_LOCALES:
        manifest_locales[ime] = {"mode": "ime"}

    manifest = {"version": 1, "locales": manifest_locales}
    (out_dir / "manifest.json").write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    (out_dir / "LICENSES.md").write_text(
        render_licenses_md(wf_version),
        encoding="utf-8",
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_OUT_DIR)
    parser.add_argument("--cache-dir", type=Path, default=DEFAULT_CACHE_DIR)
    parser.add_argument(
        "--verify",
        action="store_true",
        help="Verify existing output directory without rebuilding.",
    )
    args = parser.parse_args(argv)

    if not args.verify:
        print(f"Building Etude spellcheck dictionary packs -> {args.out_dir}")
        build_all(args.out_dir, args.cache_dir)
    verify_output(args.out_dir)
    return 0


if __name__ == "__main__":
    sys.exit(main())
