## Hexline Browser: Firefox's tab groups are "folders" in Hexline (HexlineFolders.sys.mjs), in sentence case.

## Variables:
##  $tabGroupName (String): The name of the folder.

tab-groups-list-title = Folders
tab-group-name-default = Folder
tab-group-editor-title-create = New folder
tab-group-editor-title-edit = Folder
tab-group-editor-name-label = Folder name
tab-group-editor-name-field =
  .placeholder = Example: Shopping
tab-group-editor-color-selector =
  .aria-label = Folder colour
tab-group-description = { $tabGroupName } — Folder
tab-group-preview-name =
  .aria-label = Tabs in a closed folder
tab-context-unnamed-group =
    .label = Folder

## Variables:
##  $tabCount (Number): the number of tabs that are affected by the action.
##  $splitViewCount (Number): the number of split views that are affected by the action.

tab-context-move-tab-to-new-group =
    .label =
        { $tabCount ->
            [1] Add tab to new folder
           *[other] Add tabs to new folder
        }
    .accesskey = F
tab-context-add-tab-to-group =
    .label =
        { $tabCount ->
            [1] Add to folder
           *[other] Add { $tabCount } tabs to folder
        }
    .accesskey = F
tab-context-move-tab-to-group =
    .label =
        { $tabCount ->
            [1] Add tab to folder
           *[other] Add tabs to folder
        }
    .accesskey = F
tab-context-move-split-view-to-new-group =
    .label =
        { $splitViewCount ->
            [1] Add split view to new folder
           *[other] Add split views to new folder
        }
    .accesskey = F
tab-context-move-split-view-to-group =
    .label =
        { $splitViewCount ->
            [1] Add split view to folder
           *[other] Add split views to folder
        }
    .accesskey = F
tab-context-add-split-view-to-group =
    .label = Add tabs to folder
    .accesskey = F

tab-context-move-tab-to-group-saved-groups =
    .label = Closed folders
tab-group-editor-action-new-tab =
    .label = New tab in folder
tab-group-editor-action-new-window =
    .label = Move folder to new window
# Variables:
#  $linkCount (Number): the number of shareable links in the folder.
tab-group-editor-action-copy-links =
    .label =
        { $linkCount ->
            [1] Copy link in folder
           *[other] Copy { $linkCount } links in folder
        }
tab-group-editor-action-save =
    .label = Save and close folder
tab-group-editor-action-ungroup =
    .label = Remove folder, keep tabs
tab-group-editor-action-delete =
    .label = Delete folder
tab-group-editor-action-share-group =
    .label = Share folder

tab-context-reopen-tab-group =
    .label = Reopen folder

# Variables:
#  $groupCount (Number): the number of folders that are affected by the action.
tab-context-ungroup-tab =
    .label =
        { $groupCount ->
            [1] Remove from folder
           *[other] Remove from folders
        }
    .accesskey = R

tab-groups-list-create-group-button = New folder
tab-groups-list-empty-header = Tidy up your tabs
tab-groups-list-empty-description = Right-click a tab and choose Add to folder to start a folder. Folders sit under your pinned tabs, in every workspace.
tab-groups-list-empty-button = Create a folder

tab-group-context-move-to-new-window =
    .label = Move folder to new window
tab-group-context-move-to-this-window =
    .label = Move folder to this window
tab-group-context-share-group =
    .label = Share folder
    .badge = New
tab-group-context-delete =
    .label = Delete folder
tab-group-context-open-saved-group-in-this-window =
    .label = Open folder in this window
tab-group-context-open-saved-group-in-new-window =
    .label = Open folder in new window
