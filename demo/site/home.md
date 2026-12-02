RosterMapper is an open-source tool that turns messy provider files into clean change files for your provider directory.

[Try it in the Playground](playground/)

# Introduction

## How it works

Load a roster file (`.xlsx`, `.xls` or `.csv`), review the mapped and cleaned entries, and download a clean `.xlsx` change file.

`<--- gif 1 - dropping a file and viewing the graph --->` (open in Playground)

Confirm mapping results and manually override any single column.

`<--- gif 2 -- manually override a column name -- >`

Review and edit cleaned values directly in your browser: each provider, location and billing entity once. The export keeps one record per row.

`<--- gif 5 -- make in-line edits -- >`

Export a clean change file with details and issues

`<--- gif 6 -- download the workbook -- >`

## Use in your terminal

### open a browser session

Open a UI locally and load any files directly into it. The UI allows for review and editing.

```
npx rostermapper
```

### CLI only (best for batch processing)

Generate clean change files from raw provider files directly in the CLI using the default recommendations. No in-line review or editing. Best for batch processing. Read the [CLI](#CLI) Guide for details.

```
npx rostermapper [input_file.xlsx] --sheet [sheet_name] --output [output_file.csv]
```

## Embed in your pipeline

Add RosterMapper to your roster processing pipeline using the [API](#API)

```
npm install rostermapper
```

## RosterMapper in use

RosterMapper is made [open source](https://github.com/costpluswellness/rostermapper) to support direct contracting efforts by self-insured employers nationwide. It is developed by the team at [Cost Plus Wellness](https://costpluswellness.com) for its in-house roster management pipeline.

## Schema

### Fields

RosterMapper adopts the following schema as its canonical schema. This schema was adopted by the [Cost Plus Wellness](https://costpluswellness.com) team over time. It's based on minimal-necessary. Many of the fields aren't required. Other payers or roster directories may have different requirements.

#### Provider

| Field                              | Description                                                                    | Type   | Format / values                                      |
| ---------------------------------- | ------------------------------------------------------------------------------ | ------ | ---------------------------------------------------- |
| `provider.npi`                     | 10-digit rendering provider's individual (Type 1) National Provider Identifier | digits | 10 digits, valid check digit. Checked against NPPES. |
| `provider.first_name`              | Legal first name                                                               | string |                                                      |
| `provider.middle_name`             | Middle name or middle initial                                                  | string |                                                      |
| `provider.last_name`               | Legal last name                                                                | string |                                                      |
| `provider.suffix`                  | Generational suffix                                                            | string | `Jr`, `Sr`, `II`, `IV`                               |
| `provider.degree`                  | Credentials, comma-separated if more than one                                  | string | `MD`, `DO`, `NP`                                     |
| `provider.gender`                  | Gender                                                                         | enum   | `M` or `F`                                           |
| `provider.date_of_birth`           | Date of birth                                                                  | date   | `YYYY-MM-DD`                                         |
| `provider.taxonomy_1`              | Primary NUCC taxonomy code                                                     | string | 10 characters, e.g. `207Q00000X`                     |
| `provider.taxonomy_2`              | Secondary NUCC taxonomy code                                                   | string | 10 characters                                        |
| `provider.specialty_1`             | Primary specialty                                                              | string | derived from `taxonomy_1` when missing               |
| `provider.specialty_2`             | Secondary specialty                                                            | string | derived from `taxonomy_2` when missing               |
| `provider.license_state`           | State that issued the license                                                  | enum   | 2-letter state, e.g. `TX`                            |
| `provider.license_number`          | State license number                                                           | string |                                                      |
| `provider.license_expiration_date` | State license expiration date                                                  | date   | `YYYY-MM-DD`                                         |
| `provider.dea_number`              | DEA registration number                                                        | string | 2 letters + 7 digits                                 |
| `provider.dea_expiration_date`     | DEA registration expiration date                                               | date   | `YYYY-MM-DD`                                         |
| `provider.caqh_id`                 | CAQH ProView provider ID                                                       | digits |                                                      |
| `provider.email`                   | Provider's email address                                                       | string |                                                      |

#### Practice

| Field                    | Description                                              | Type   | Format / values           |
| ------------------------ | -------------------------------------------------------- | ------ | ------------------------- |
| `practice.dba`           | Public name of the practice (doing business as)          | string |                           |
| `practice.location_name` | Site, location or clinic name, if different from the DBA | string |                           |
| `practice.address_1`     | Street address of the service location                   | string |                           |
| `practice.address_2`     | Suite, unit or floor                                     | string |                           |
| `practice.city`          | City of the service location                             | string |                           |
| `practice.state`         | State of the service location                            | enum   | 2-letter state, e.g. `TX` |
| `practice.zip`           | ZIP code of the service location                         | digits | `XXXXX`                   |
| `practice.phone`         | Phone number for this location                           | digits | `XXX-XXX-XXXX`            |
| `practice.fax`           | Fax number for this location                             | digits | `XXX-XXX-XXXX`            |
| `practice.website`       | Public website, if available                             | string |                           |

#### Billing Entity

| Field                | Description                                   | Type   | Format / values                   |
| -------------------- | --------------------------------------------- | ------ | --------------------------------- |
| `billing.tax_id`     | Federal tax ID (TIN) as it appears on the W-9 | digits | `XX-XXXXXXX`                      |
| `billing.legal_name` | Legal name of the tax ID (W-9)                | string | often ends in `PLLC`, `PA`, `Inc` |
| `billing.npi`        | Group (Type 2) billing NPI                    | digits | 10 digits, valid check digit      |
| `billing.address_1`  | Billing or remit-to street address            | string | often a PO Box                    |
| `billing.address_2`  | Billing address suite or unit                 | string | often empty                       |
| `billing.city`       | Billing city                                  | string |                                   |
| `billing.state`      | Billing state                                 | enum   | 2-letter state                    |
| `billing.zip`        | Billing ZIP code                              | digits | `XXXXX`                           |
| `billing.phone`      | Billing phone number                          | digits | `XXX-XXX-XXXX`                    |

#### Network

| Field                         | Description                                                                                                                                                 | Type    | Format / values                     |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ----------------------------------- |
| `network.contract_id`         | The contract in your system this roster belongs to, typed at Download or set with `--contract-id`                                                           | string  |                                     |
| `network.sender_email`        | Email address of whoever sent the roster, typed at Download or set with `--sender-email`                                                                    | string  |                                     |
| `network.action_type`         | Action the sender is requesting. Detected per row when the file has no action column: TERM if the sheet or file name mentions a termination, otherwise ADD. | enum    | `ADD`, `UPDATE`, `TERM`             |
| `network.effective_date`      | Requested effective date of the add, update or termination                                                                                                  | date    | `YYYY-MM-DD`                        |
| `network.is_primary_location` | Whether this is the provider's primary service location                                                                                                     | boolean | `0` or `1`                          |
| `network.location_type`       | Role of this location for the provider                                                                                                                      | enum    | `Primary`, `Secondary`, `Alternate` |
| `network.show_in_dir`         | Whether to show this entry in member-facing provider search                                                                                                 | boolean | `0` or `1`                          |
| `network.provider_type`       | Clinical role; can determine the pay rate                                                                                                                   | enum    | `PCP`, `SPEC`, `APP`, `HOSP`, `BH`  |
| `network.is_pcp`              | Whether the provider is a primary care provider (some files use this instead of `provider_type`)                                                            | boolean | `0` or `1`                          |
| `network.is_bh`               | Whether the provider is a behavioral health provider                                                                                                        | boolean | `0` or `1`                          |
| `network.hospital_based`      | Whether the provider practices only in a hospital setting                                                                                                   | boolean | `0` or `1`                          |
| `network.note`                | Free-text note, most often the termination reason                                                                                                           | string  |                                     |

#### File

| Field           | What it holds                                                                                                                                                                                                                                                       |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `file.name`     | File name and extension                                                                                                                                                                                                                                             |
| `file.sheet`    | Sheet name                                                                                                                                                                                                                                                          |
| `file.action`   | `adds`, `terms`, `update` or `mixed` (rows with different actions): set by the user, otherwise detected                                                                                                                                                             |
| `file.category` | `individual` or `facility`: set with `--category`, else `facility` when the sheet or file name says so, else `individual` when a column holds the provider's NPI, name, birth date or gender, else `facility` when only a practice or billing organization is named |

### Aliases

Headers that map to each field, as they appear in files. Matching ignores case, punctuation and spacing, and expands abbreviations first (see [Normalize](#Normalize)). *Inverted* headers map with the meaning flipped; *maybe* headers are only suggested.

| Field | Aliases |
| --- | --- |
| `provider.npi` | npi, individual npi, rendering npi, provider_npi, NPI Individual, Type 1 NPI, Practitioner NPI, NPI Number, Prov NPI |
| `provider.first_name` | first name, provider first name, FirstName, First, Given Name, Fname, Practitioner First Name |
| `provider.middle_name` | middle name, middle initial, mi, provider middle name, MiddleName, Middle, M.I., Middle Init |
| `provider.last_name` | last name, provider last name, LastName, Last, Surname, Family Name, Lname, Practitioner Last Name |
| `provider.suffix` | suffix, name suffix, Generation |
| `provider.degree` | degree, degrees, title, titles, Type of Provider, Credentials, Credential, Professional Degree, Designation, Licensure |
| `provider.gender` | sex, provider gender, Gender |
| `provider.date_of_birth` | date of birth, provider date of birth, birth date, DOB, BirthDate, D.O.B. |
| `provider.taxonomy_1` | taxonomy, taxonomy code, primary taxonomy, primary taxonomy code, taxonomy 1, taxonomy 1 code, specialty 1 taxonomy code, Taxonomy1Code, NUCC Code |
| `provider.taxonomy_2` | taxonomy 2, taxonomy code 2, secondary taxonomy, secondary taxonomy code, taxonomy 2 code, specialty 2 taxonomy code, Taxonomy2Code, Sub Specialty Taxonomy |
| `provider.specialty_1` | specialty, primary specialty, specialty 1, specialty description, taxonomy description, taxonomy 1 description, directory verbiage primary specialty, Specialty1, Taxonomy1Description, Primary Specialty Description |
| `provider.specialty_2` | secondary specialty, specialty 2, sub specialty, subspecialty, taxonomy 2 description, Specialty2, Taxonomy2Description, Secondary Specialty Description |
| `provider.license_state` | licensing state, state license state, license issuing state, License State, Lic State, Issuing State |
| `provider.license_number` | state license, state license number, license number1, license number 1, St. License#, LicenseNumber_1, License Number, License #, Lic #, Medical License Number |
| `provider.license_expiration_date` | license expiration date, license expiration, license expiration 1, state license expiration date, St. License Expiration Date, LicExpiration1, License Exp Date, Lic Exp |
| `provider.dea_number` | dea, dea number, dea registration number, DEA Registration, DEA Reg # |
| `provider.dea_expiration_date` | dea expiration date, dea expiration, DEA Expired, DEA Exp Date, DEA Exp |
| `provider.caqh_id` | caqh id, caqh, caqh number, caqh provider id |
| `provider.email` | email address, provider email, provider email address |
| `practice.dba` | practice dba, doing business as, doing business as name, practice name, group name, account name, DBA, DBA Name, Group Practice Name |
| `practice.location_name` | location name, location alias, site name, clinic name, office location name, facility name, primary group name, primary practice name |
| `practice.address_1` | address, address line 1, address 1, street address, location address, office address, physical address line 1, primary office address line 1, street 1, street1, address_line1, Service Address, Practice Address, primary address line 1, primary office address |
| `practice.address_2` | address line 2, address 2, suite, location address 2, physical address line 2, primary address line 2, primary office address line 2, street 2, street2, address_line2 (if any), Address2, Ste, Unit |
| `practice.city` | city, location city, physical city, primary office city, Practice City, Service City, Office City |
| `practice.state` | state, location state, physical state, physical state province, primary office state, ST, Practice State, Service State, Office State |
| `practice.zip` | zip, zip code, location zip, physical zip, primary office zip, Physical Zip/Postal Code, ZIP+4, Postal Code, Practice Zip |
| `practice.phone` | phone, phone number, telephone, office phone, location phone, primary office phone, account phone, Practice Phone, Appointment Phone |
| `practice.fax` | fax, fax number, office fax, location fax, primary office fax, account fax, Practice Fax |
| `practice.website` | website, url, practice url, practice website, Web Address |
| `billing.tax_id` | tax id, tax id number, federal tax id, provider tax id, location tax id, primary practice tax id, group tax id, TIN, TaxID, Provider TIN, Primary Practice TIN, EIN, FEIN, TIN Number, Group TIN |
| `billing.legal_name` | tax id name, pay to name, legal name, legal business name, w 9 name, group legal name, office name, billing group name, entity name, TIN Name; maybe: group name |
| `billing.npi` | billing npi, group npi, group billing npi, billing group npi, type 2 npi, type ii npi, organization npi, Pay-to NPI |
| `billing.address_1` | billing address, billing address line 1, billing address 1, billing street, remit address, pay to address, billing_address_line1, Billing Addr Line 1, BillingAddress_1, Remit To Address |
| `billing.address_2` | billing address line 2, billing address 2, billing_address_line2, Billing Addr Line 2, Billing Suite, Remit Address 2 |
| `billing.city` | billing city, BillingCity, Remit City, Pay-to City |
| `billing.state` | billing state, billing state province, BillingState, Remit State, Pay-to State |
| `billing.zip` | billing zip, Billing Zip/Postal Code, BillingZip, Billing Zip Code, Remit Zip, Pay-to Zip |
| `billing.phone` | billing phone, billing phone number, billing telephone |
| `network.action_type` | action, action type, action code, action requested, requested action, request type, change type, type of change, type of request, transaction type, Action ADD/CHANGE, Action ADD/CHANGE/TERM, add/term, add/change, add/change/term, add/term/change, add/update/term, add/delete, add or term, add, change or term, Category, Changes to be Made, Payer Status |
| `network.effective_date` | effective date, contract effective date, effective date with contract, requested date of change, requested date, termination effective date, termination date, start date, Requested Effective Date, Effective Date of Change, Provider Location Start Date, current_effective_date, Effective Date Change, Eff Date, Participation Date, Term Date, SPA Term Date, Health Plan Term Date, Provider Location End Date, End Date, Term Eff Date, Termed Date |
| `network.is_primary_location` | primary location, primary provider location, is primary, primary_loc (y/n), Primary Office, Primary Site |
| `network.location_type` | primary or secondary, location type |
| `network.show_in_dir` | show in directory, directory listing, print in directory, include in directory, display in directory, show_in_dir (y/n), Directory, List in Directory, Publish; inverted: exclude from directory |
| `network.provider_type` | PCP SPC, provider type, role, care type, pcp spec, pcp specialist, primary care or specialist, Provider Category, Provider Role, Specialist/PCP |
| `network.is_pcp` | is pcp, pcp provider |
| `network.is_bh` | behavioral health provider |
| `network.hospital_based` | hospital based, facility based |
| `network.note` | term reason, note, reason for termination, reason, comment, comments, reason for leaving, Termination Reason, Termination Comments, Reason for Term |

# Processing steps

Every roster goes through the same six steps.

## 1. Read

Read any `xlsx`, `xls` or `csv` into a sheet of rows. By default, all sheets are read and reviewed by the user independently. The action type is automatically detected, unless overridden by the user. User can specify `ADD` or `TERM`, or `UPDATE`.

SSN columns and SSN-shaped values are removed as the file is read. They're never shown, kept or exported.

## 2. Map

RosterMapper automatically maps incoming columns to roster fields using an extensive list of aliases (see [Aliases](#Aliases)). Override a specific mapping directly in the UI or via a custom mapping file (see [CLI](#CLI) Guides for details.)

### Identify Header row

RosterMapper scans the first 30 rows and picks the one that looks most like labels, with data below it. Alternatively, you can manually override the row.

### Normalize

Headers are all transformed to lower case with no underscores (e.g. `PROV_FIRST_NM` becomes `prov first nm`). Abbreviations are transformed to full words to improve mapping quality.

- `prov` → `provider`
- `addr` → `address`
- `dob` → `date of birth`
- `loc` → `location`
- `tin` → `tax id`
- `ind` → `individual`
- `eff` → `effective`
- `lic` → `license`
- `l1` → `line 1`
- `l2` → `line 2`
- `postal` → `zip`
- `num` → `number`
- `exp` → `expiration`
- `st.` → `state`
- `term` → `termination`
- `grp` → `group`
- `biling` → `billing`

### Column Profiling

Value types are detected and columns are profiled as `NPI`, `TIN`, `date`, `phone`, `ZIP`, `state` and so on, based on the digit checks and patterns.

### Match to fields

Each header is compared with every field's aliases (see [Aliases](#Aliases)) and each field is given best-scoring column.

Columns not mapped are grouped as suggested, no match, other addresses (need a transform) and ignored. The UI offers them as one-click pills; the CLI shows `maybe <field>`.

## 3. Standardize

Values are grouped by entity and each value is cleaned into its standard format. Any values that don't match the column's formatting are flagged for review (e.g. an `NPI` that fails the digit check... etc.):

- Dates become `YYYY-MM-DD`
- NPIs are checked for 10-digits (`XXXXXXXXXX`)
- tax IDs become `XX-XXXXXXX`
- ZIP Codes are trimmed to 5 digits
- phones become `XXX-XXX-XXXX`
- States become two-letter codes
- Yes/No becomes `1`/`0`
- Provider types become `SPEC`, `PCP`, `BH`, `APP` or `HOSP`
- location types `Primary`, `Secondary` or `Alternate`
- actions `ADD`, `UPDATE` or `TERM`
- Names and cities in ALL CAPS or lowercase become Title Case;
- degrees lose their dots (`M.D.` → `MD`);
- license, taxonomy and DEA codes become uppercase; emails lowercase
- taxonomy codes not in the [NUCC](#NUCC) list are flagged
- PO boxes become `PO Box 123`
- Anything that can't be cleaned is kept as written and flagged

During the check, rows where the primary NPI is blank or `N/A` or fails the 10-digit check are dropped out.

## 4. Validate

Use outside sources to verify data accuracy, specifically for NPIs and addresses. Taxonomy codes are checked earlier, in Standardize, against the [NUCC](#NUCC) list built into RosterMapper.

### NPPES

Type I and Type II NPIs are sent to - **NPPES** ([NPI Registry](https://npiregistry.cms.hhs.gov/)) via API call to check for details. This validation step answers the questions: does this NPI exist and is it currently active? Do the details provided match the public records? 

Any mismatches are flagged to the user. If the incoming NPI has a different last name than in NPPES, preference is given to the incoming name as it may be more recent. Click "Use" to use the NPPES version. Similarly, if there's a mismatch in the taxonomy codes, precedence is given to the input code as NPPES is often slow to update them. The NPPES taxonomy code is shown as a suggestion. If the taxonomy code field is empty, however, it will be filled with the provider's primary taxonomy in NPPES. When the last name is nothing like NPPES's, NPPES is also searched by the roster's name: if it has the provider under another NPI, the row is left out with that NPI suggested ("Use" puts it in and keeps the row).

Large differences are more serious: If the first and last name don't match NPPES's, it's likely that the NPI belongs to someone else. An error is displayed and the row is left out. 

### US Census Geocoder

Practice and billing addresses are sent to US Census Geocoder to make sure the address exists, and return the standard format. Matched addresses adopt the Census geocoder's city, state and ZIP, and a suite left in address line 1 moves to line 2.

An address it can't find is retried with the street alone (no suite or building name) and with the 2020 address ranges. Still not found is shown but isn't an issue: many newer and commercial addresses aren't in the Census street ranges.

### NUCC

The [NUCC Health Care Provider Taxonomy](https://www.nucc.org/index.php/code-sets-mainmenu-41/provider-taxonomy-mainmenu-40) (v26.1) ships with RosterMapper, so checking a taxonomy code sends nothing.

### What's sent

Only an NPI, a provider's name or an address line is sent to NPPES and the Census geocoder. Answers are cached between runs (NPPES for 7 days, Census for 90). Turn either off with `--no-nppes` or `--no-census`, or under External sources in the UI.

## 5. Review

Incoming roster files are typically 1 record per row. It helps to visualize as a graph of identities, where each identity is unique. This makes the editing and review process much easier and intuitive.

`<---- needs a gif or img of graph UI ---- >`

## 6. Export

Export the cleaned roster as a change file, one record per row: a workbook per sheet, `RM_<file>_<sheet>.xlsx`, with the tabs below. From the CLI, `-o file.csv` writes the records as a `.csv` instead, with rows left out in `<name>_issues.csv`. Each row is classified with the requested action `ADD` / `TERM` / `UPDATE`. This exported file is what payers would use to process changes in their directory.

| Tab      | What it holds                                                                                                                                      |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Summary  | The file, the lookups used, and per sheet: header row, action and category (and why), columns mapped, rows moved forward, left out and with issues |
| Mapping  | Each column, the field it went to (or why not), its score and why; then required fields no column holds                                            |
| Data     | the requested roster changes, 1-record-per-row                                                                                                     |
| Issues   | One line per problem, on every row, with whether the row was left out                                                                              |
| Left out | Each row left out, the reason, other issues, and its values, so it can be fixed and sent again                                                     |

# CLI

## Get Started

Run RosterMapper with `npx`. The CLI requires Node.js 22 or later.

```
npx rostermapper [roster.xlsx]
```

This opens a UI session locally with all tabs from the file loaded. Adjust the mapping (if needed), review the cleaned values, and download the change file as an `.xlsx` workbook directly in the browser. Add `--output` (or `--no-ui`) to stay in the terminal.

To open a fresh session with no files, run:

```
npx rostermapper
```

## Installation

For regular use, install RosterMapper globally

```
npm install -g rostermapper
rostermapper 
```

# API

```
npm install rostermapper
```

```ts
import { mapFile, writeOutput } from 'rostermapper/node';

const { file, results } = await mapFile('roster.xlsx');   // read, map, standardize, validate, review
writeOutput(file, results, 'output');                     // output/RM_roster_<sheet>.xlsx
```

| Import | What it has | Runs in |
| --- | --- | --- |
| `rostermapper` | The pipeline (`runSheets`) and every step's functions. No I/O. | Node and the browser |
| `rostermapper/workbook` | Reading xlsx, xls and csv (SSNs removed) and writing workbooks | Node and the browser |
| `rostermapper/node` | What the CLI runs: `mapFile`, `mapFiles`, `writeOutput`, live NPPES and Census lookups | Node |

See [Usage](https://github.com/costpluswellness/rostermapper/blob/main/docs/usage.md#library) for every option.
