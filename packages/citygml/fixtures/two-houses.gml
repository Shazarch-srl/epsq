<?xml version="1.0" encoding="UTF-8"?>
<!-- Made for EPSq's tests: two houses with the content real files have, and some it cannot keep. -->
<CityModel xmlns="http://www.opengis.net/citygml/3.0"
  xmlns:app="http://www.opengis.net/citygml/appearance/3.0"
  xmlns:bldg="http://www.opengis.net/citygml/building/3.0"
  xmlns:con="http://www.opengis.net/citygml/construction/3.0"
  xmlns:gen="http://www.opengis.net/citygml/generics/3.0"
  xmlns:gml="http://www.opengis.net/gml/3.2"
  xmlns:xlink="http://www.w3.org/1999/xlink">
  <gml:name>Two houses</gml:name>
  <gml:boundedBy>
    <gml:Envelope srsName="urn:ogc:def:crs:EPSG::25833" srsDimension="3">
      <gml:lowerCorner>393300 5819750 34</gml:lowerCorner>
      <gml:upperCorner>393332 5819760 40</gml:upperCorner>
    </gml:Envelope>
  </gml:boundedBy>
  <cityObjectMember>
    <bldg:Building gml:id="house-1">
      <gml:name>First house</gml:name>
      <creationDate>2014-10-08T00:00:00</creationDate>
      <externalReference>
        <ExternalReference>
          <targetResource>urn:example:cadastre:1</targetResource>
          <informationSystem>http://example.org/cadastre</informationSystem>
        </ExternalReference>
      </externalReference>
      <genericAttribute>
        <gen:StringAttribute>
          <gen:name>Survey: campaign</gen:name>
          <gen:value>2014-07-28</gen:value>
        </gen:StringAttribute>
      </genericAttribute>
      <genericAttribute>
        <gen:MeasureAttribute>
          <gen:name>PlannedArea</gen:name>
          <gen:value uom="m2">120.5</gen:value>
        </gen:MeasureAttribute>
      </genericAttribute>
      <boundary>
        <con:GroundSurface gml:id="h1-ground">
          <lod2MultiSurface>
            <gml:MultiSurface gml:id="h1-ground-ms">
              <gml:surfaceMember>
                <gml:Polygon gml:id="h1-ground-p"><gml:exterior><gml:LinearRing><gml:posList>393300 5819750 34 393300 5819760 34 393312 5819760 34 393312 5819750 34 393300 5819750 34</gml:posList></gml:LinearRing></gml:exterior></gml:Polygon>
              </gml:surfaceMember>
            </gml:MultiSurface>
          </lod2MultiSurface>
        </con:GroundSurface>
      </boundary>
      <boundary>
        <con:WallSurface gml:id="h1-south">
          <gml:name>South wall</gml:name>
          <lod2MultiSurface>
            <gml:MultiSurface gml:id="h1-south-ms">
              <gml:surfaceMember>
                <gml:Polygon gml:id="h1-south-p"><gml:exterior><gml:LinearRing><gml:posList>393300 5819750 34 393312 5819750 34 393312 5819750 40 393300 5819750 40 393300 5819750 34</gml:posList></gml:LinearRing></gml:exterior></gml:Polygon>
              </gml:surfaceMember>
            </gml:MultiSurface>
          </lod2MultiSurface>
        </con:WallSurface>
      </boundary>
      <boundary>
        <con:WallSurface gml:id="h1-east">
          <lod2MultiSurface>
            <gml:MultiSurface gml:id="h1-east-ms">
              <gml:surfaceMember>
                <gml:Polygon gml:id="h1-east-p"><gml:exterior><gml:LinearRing><gml:posList>393312 5819750 34 393312 5819760 34 393312 5819760 40 393312 5819750 40 393312 5819750 34</gml:posList></gml:LinearRing></gml:exterior></gml:Polygon>
              </gml:surfaceMember>
            </gml:MultiSurface>
          </lod2MultiSurface>
        </con:WallSurface>
      </boundary>
      <boundary>
        <con:WallSurface gml:id="h1-north">
          <lod2MultiSurface>
            <gml:MultiSurface gml:id="h1-north-ms">
              <gml:surfaceMember>
                <gml:Polygon gml:id="h1-north-p"><gml:exterior><gml:LinearRing><gml:posList>393312 5819760 34 393300 5819760 34 393300 5819760 40 393312 5819760 40 393312 5819760 34</gml:posList></gml:LinearRing></gml:exterior></gml:Polygon>
              </gml:surfaceMember>
            </gml:MultiSurface>
          </lod2MultiSurface>
        </con:WallSurface>
      </boundary>
      <boundary>
        <con:WallSurface gml:id="h1-west">
          <lod2MultiSurface>
            <gml:MultiSurface gml:id="h1-west-ms">
              <gml:surfaceMember>
                <gml:Polygon gml:id="h1-west-p"><gml:exterior><gml:LinearRing><gml:posList>393300 5819760 34 393300 5819750 34 393300 5819750 40 393300 5819760 40 393300 5819760 34</gml:posList></gml:LinearRing></gml:exterior></gml:Polygon>
              </gml:surfaceMember>
            </gml:MultiSurface>
          </lod2MultiSurface>
        </con:WallSurface>
      </boundary>
      <boundary>
        <con:RoofSurface gml:id="h1-roof">
          <lod2MultiSurface>
            <gml:MultiSurface gml:id="h1-roof-ms">
              <gml:surfaceMember>
                <gml:Polygon gml:id="h1-roof-p"><gml:exterior><gml:LinearRing><gml:posList>393300 5819750 40 393312 5819750 40 393312 5819760 40 393300 5819760 40 393300 5819750 40</gml:posList></gml:LinearRing></gml:exterior></gml:Polygon>
              </gml:surfaceMember>
            </gml:MultiSurface>
          </lod2MultiSurface>
        </con:RoofSurface>
      </boundary>
      <lod2Solid>
        <gml:Solid gml:id="h1-solid">
          <gml:exterior>
            <gml:Shell>
              <gml:surfaceMember xlink:href="#h1-ground-p"/>
              <gml:surfaceMember xlink:href="#h1-south-p"/>
              <gml:surfaceMember xlink:href="#h1-east-p"/>
              <gml:surfaceMember xlink:href="#h1-north-p"/>
              <gml:surfaceMember xlink:href="#h1-west-p"/>
              <gml:surfaceMember xlink:href="#h1-roof-p"/>
            </gml:Shell>
          </gml:exterior>
        </gml:Solid>
      </lod2Solid>
      <con:height>
        <con:Height>
          <con:highReference>highestRoofEdge</con:highReference>
          <con:lowReference>lowestGroundPoint</con:lowReference>
          <con:status>measured</con:status>
          <con:value uom="m">6</con:value>
        </con:Height>
      </con:height>
      <bldg:function codeSpace="http://example.org/functions">1000</bldg:function>
      <bldg:storeysAboveGround>2</bldg:storeysAboveGround>
      <bldg:buildingSubdivision>
        <bldg:Storey gml:id="h1-storey">
          <bldg:buildingRoom xlink:href="#h1-room"/>
          <bldg:buildingRoom xlink:href="#h1-attic"/>
        </bldg:Storey>
      </bldg:buildingSubdivision>
      <bldg:buildingRoom>
        <bldg:BuildingRoom gml:id="h1-room">
          <lod2MultiSurface>
            <gml:MultiSurface>
              <gml:surfaceMember>
                <gml:OrientableSurface orientation="-">
                  <gml:baseSurface xlink:href="#h1-ground-p"/>
                </gml:OrientableSurface>
              </gml:surfaceMember>
            </gml:MultiSurface>
          </lod2MultiSurface>
        </bldg:BuildingRoom>
      </bldg:buildingRoom>
      <bldg:address>
        <Address>
          <xalAddress/>
        </Address>
      </bldg:address>
    </bldg:Building>
  </cityObjectMember>
  <cityObjectMember>
    <bldg:Building gml:id="house-2">
      <gml:name>Second house</gml:name>
      <lod0MultiSurface>
        <gml:MultiSurface gml:id="h2-ms">
          <gml:surfaceMember>
            <gml:Polygon gml:id="h2-p"><gml:exterior><gml:LinearRing><gml:posList>393320 5819750 34 393332 5819750 34 393332 5819760 34 393320 5819760 34 393320 5819750 34</gml:posList></gml:LinearRing></gml:exterior></gml:Polygon>
          </gml:surfaceMember>
        </gml:MultiSurface>
      </lod0MultiSurface>
      <bldg:function codeSpace="http://example.org/functions">1000</bldg:function>
    </bldg:Building>
  </cityObjectMember>
  <appearanceMember>
    <app:Appearance>
      <app:theme>photos</app:theme>
    </app:Appearance>
  </appearanceMember>
</CityModel>
